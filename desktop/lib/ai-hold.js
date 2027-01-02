// Holds the queue of hidden applications while the chosen AI's plan is signed out, and looks now and then whether it is signed in again.
// Why (2 Jan 2027, a real person's batch): every queued form was opened against the same signed-out AI and stood at "Filling". Claude Code and Codex are asked with their own free status command;
// Antigravity has none, so its one tiny check is used (signed out it stops before any model is asked). A program that cannot say ('unknown') holds for the usual hour only (lib/ai-paused.js).
// Invariants: it only reads the kept stop and clears it on a proven sign-in; another AI chosen is never held. Guard: test/unit/main/journeys-ai-signed-out.test.js.
import {engineOf} from './ai/names.js';
import {pausedNow} from './ai-paused.js';

const LOOK_EVERY_MS = {cli: 60_000, codex: 60_000, antigravity: 5 * 60_000};

/** The program's own word on `engine` -> 'signed-in' | 'signed-out' | 'unknown'. */
export async function probeLogin(engine, storage) {
  if (engine === 'antigravity') return (await (await import('./ai/antigravity-cli.js')).verifyAntigravity(storage)).login || 'unknown';
  const {loginStatus} = await import('./plan-login.js');
  if (engine === 'codex') { const {codexBinary, codexEnv} = await import('./ai/codex-cli.js'), file = codexBinary(); return file ? loginStatus('openai', file, {env: codexEnv()}) : 'unknown'; }
  const file = (await import('./ai/claude-binary.js')).claudeBinary();
  return file ? loginStatus('claude', file, {env: (await import('./ai/claude-code-cli.js')).cleanEnv()}) : 'unknown';
}

/** -> {signedOut(): is the chosen AI's kept stop a sign-out, holds(onBack): does the queue wait now; starts a look when one is due and calls onBack when it no longer waits}. */
export function createAiHold(storage, {probe = probeLogin, now = Date.now, log = () => {}} = {}) {
  let looked = 0, looking = false, waited = true, last = {engine: '', at: '', login: ''};
  const kept = () => { const settings = storage?.settings?.(), stop = settings?.aiPaused; return stop?.reason === 'signedOut' && stop.engine === engineOf(storage) ? stop : null; };
  // Until the first look at a stop answers, the queue waits: a restart forgets what the last look said, and an hour-old stop alone would let the forms start against a signed-out AI.
  const waits = stop => !!LOOK_EVERY_MS[stop.engine] && (last.engine !== stop.engine || last.at !== stop.at || last.login === 'signed-out') || !!pausedNow(storage.settings(), stop.engine, now());
  async function look({engine, at}, onBack) {
    looking = true;
    try {
      const login = await probe(engine, storage).catch(error => { log('apply', 'the AI sign-in was not looked at', {engine, error: String(error?.message || error)}); return 'unknown'; });
      last = {engine, at, login};
      const stop = kept();
      if (stop?.engine !== engine || stop.at !== at) return;   // another AI or a newer sign-out since the look began: this answer is not about it
      const back = login === 'signed-in';
      if (back) { storage.saveSettings({aiPaused: null}); log('apply', 'the AI is signed in again: the queue goes on', {engine}); }
      if (back || waited && !waits(stop)) { waited = false; onBack?.(); }
    } finally { looking = false; }
  }
  return {
    signedOut: () => !!kept(),
    holds(onBack) {
      const stop = kept();
      if (!stop) return false;
      if (!looking && LOOK_EVERY_MS[stop.engine] && now() - looked >= LOOK_EVERY_MS[stop.engine]) { looked = now(); void look(stop, onBack); }
      return waited = waits(stop);
    },
  };
}
