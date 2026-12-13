// Keeps what a real task heard about the person's plan (Claude Code, Codex) in the plan's own record, beside Verify's answer (owner, 12 Dec 2026: "Can we detect also a
// subscription that is not active anymore ?"): a call that says "not logged in" marks it signed out, so Settings' plan card and the AI question (lib/ai-needed.js) say
// "can't run: sign in, or your plan has run out" before the next task fails too. A good answer clears only that mark; Verify's own failures stay Verify's.
// A usage limit is never kept here: it resets by itself, and a kept one would block every press after it did until Verify ran.
import {onPlanVerdict} from './ai/refusals.js';

const RECORD = {claude: 'claudeCode', openai: 'codex', google: 'antigravity'};
const HEARD = 'A task said the plan is not signed in.';
let stopLast = () => {};

/**
 * Starts keeping plan verdicts: getStorage() -> the storage (or null before it exists), onSignedOut(family) fires once per new sign-out, now() -> ISO time.
 * One watcher per process (a second start replaces the first). Writes only the plan's own record (RECORD). Returns the stop function.
 */
export function watchPlanHealth(getStorage, {onSignedOut = () => {}, now = () => new Date().toISOString()} = {}) {
  stopLast();
  stopLast = onPlanVerdict(({family, ok}) => {
    const storage = getStorage(), key = RECORD[family];
    if (!storage || !key) return;
    const last = storage.settings()[key] || {};
    if (ok) {
      if (last.failure === 'signed-out' && last.error === HEARD) storage.saveSettings({[key]: {...last, authenticated: true, login: 'signed-in', failure: '', error: '', checkedAt: now()}});
      return;
    }
    if (last.failure === 'signed-out') return;   // already said: not news
    storage.saveSettings({[key]: {...last, authenticated: false, login: 'signed-out', failure: 'signed-out', error: HEARD, checkedAt: now()}});
    onSignedOut(family);
  });
  return stopLast;
}
