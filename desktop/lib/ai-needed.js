// Why an AI task cannot run now, and which AI to go back to (owner, 8 Dec 2026, point 5 of the AI switch): Apply and every AI task answer
// {needsAi, reason, fix, engine, retry, previous}; preload.cjs holds that press and the window asks "Your AI isn't working yet: <reason>" with one button, Fix in Settings
// (renderer/pages/ai-needed-ask.js; owner, 11 Dec 2026), which opens Settings → Connections → AI and lets the press go. retry and previous stay in the answer (the main tests read
// them) but the question no longer offers Try again or Switch back. The previous AI is the last one that could run, kept in settings.aiPrevious by every switch.
import '../i18n/ai-switch.js';
import '../i18n/ai-engines.js';
import {getLocale, t} from '../i18n/index.js';
import {stopReason} from '../i18n/ai-stop-words.js';
import {pausedNow} from './ai-paused.js';
import * as aiFree from './ai-free.js';
import {facts, readiness} from './plan-readiness.js';
import {keyHealth} from './ai-key-health.js';
import {ENGINE} from '../renderer/ai-engines.js';

const MISSING = new Set(['app-only', 'nothing', 'elsewhere']);   // no CLI on this computer
const CANNOT = new Set([...MISSING, 'limit', 'sign-in', 'needs-git', 'broken', 'too-old', 'check-failed']);   // its last real check said no ('checking' and 'ready' go on)
/** Claude Code's or Codex's state from what this computer and the last real check (Verify) say: no AI call (lib/plan-readiness.js). */
const cliStateOf = (family, settings) => readiness(facts(family, {settings}));
/** The CLI state's reader; a test replaces `of` with a stand-in so nothing depends on the machine's own Claude Code or Codex. */
export const cliStates = {of: cliStateOf};
/** The AI in use as the window names it: 'free' (Built-in AI's token in the Anthropic slot), an id of renderer/ai-engines.js ENGINE, or '' when none is chosen. */
// Free is in charge only while no other engine was picked after it (the window's rule, renderer/ai-engine-view.js usingFree): its flag stays on after a switch to Claude Code.
export const inUse = settings => (aiFree.isOn(settings) && (!settings.aiEngine || settings.aiEngine === 'api') ? 'free' : settings?.aiEngine || '');

/** The AI in use stopped on its last call and the stop still holds (lib/ai-paused.js pausedNow): the stop's own words, the fix where that AI is set up.
 * The Built-in AI ('free') never matches: no stop is kept for it (renderer/ai-stop.js leaves its limits out), its limits are lib/ai-caps.js's own dialog. */
function heldTrouble(settings, engine, now) {
  const held = pausedNow(settings, engine, now);
  return held && {reason: stopReason(held, getLocale()), fix: ENGINE[engine]?.program ? 'cli' : 'change', engine, retry: true, held: true};
}

/**
 * Can the AI in use run? -> null when it can, else {reason, fix, engine, retry}: the reason in the person's words (lower case, no full stop; the window capitalises it),
 * fix 'add' | 'change' | 'cli' | 'choose' (what fixes it, in Settings → Connections → AI), retry: set up, but it could not run
 * (a plan to sign in to or pay); Settings' plan card checks it again there (owner, 10 Dec 2026: "I paid my codex/claude subscription. Try again").
 * refused: also count a key the provider refused (lib/ai-key-health.js). A press does not: Apply never stopped on that verdict, which can be stale (e2e #4569, 9 Dec 2026);
 * the AI to go back to does, so a refused key is never offered. A stop the AI's last call kept (lib/ai-paused.js) counts for its hour: it is that call's own verdict, not a stale check.
 * cliState(family, settings): a test's stand-in for the CLI's state; now: the clock the kept stop's hour is read with (a test pins it).
 */
export function aiTrouble(storage, {refused = false, cliState = cliStates.of, now = Date.now()} = {}) {
  const settings = storage.settings(), engine = inUse(settings);
  if (!engine || (engine === 'free' && !storage.secret('ANTHROPIC_API_KEY'))) return {reason: t('aiSwitch.reasonNone'), fix: 'choose', engine: '', retry: false};
  const held = heldTrouble(settings, engine, now);
  if (held) return held;
  const {family, program, key: secret, name} = ENGINE[engine] || {};
  if (program) {
    const state = cliState(family, settings);
    if (!CANNOT.has(state)) return null;
    if (state === 'too-old') return {reason: t('aiEngines.tooOldReason', {name: program}), fix: 'cli', engine, retry: true};
    return {reason: t(MISSING.has(state) ? 'aiSwitch.reasonCliMissing' : 'aiSwitch.reasonCli', {name: program}), fix: 'cli', engine, retry: true};
  }
  if (!secret) return null;
  const key = t(name);
  if (!storage.secret(secret)) return {reason: t('aiSwitch.reasonKeyMissing', {key}), fix: 'add', engine, retry: false};
  const health = refused ? keyHealth(storage, engine) : null;
  return health?.rejected ? {reason: t(health.why === 'credits' ? 'aiSwitch.reasonKeyNoCredits' : 'aiSwitch.reasonKeyRejected', {key}), fix: 'change', engine, retry: true} : null;
}

/** Why the chosen plan (Claude Code, Codex) cannot run, in the person's words, or '' (an API key's trouble is the window's own: state().aiKeyBad). Settings' AI row reads it. */
export const planTrouble = storage => { const trouble = aiTrouble(storage); return trouble?.fix === 'cli' ? trouble.reason : ''; };

/**
 * The answer of an AI task that cannot start: null when the AI in use can run, else {ok: false, needsAi: true, reason, fix, engine, retry, previous, error}. options: aiTrouble's.
 * previous: the AI to offer going back to ('' when there is none, or it is the one in use); error: the same words for a screen that only prints errors.
 */
export function aiNeed(storage, options = {}) {
  const trouble = aiTrouble(storage, options);
  if (!trouble) return null;
  const {reason, fix, engine, retry, held = false} = trouble;
  const kept = storage.settings().aiPrevious || '';
  const previous = kept && kept !== inUse(storage.settings()) ? kept : '';
  return {ok: false, needsAi: true, reason, fix, engine, retry, ...(held ? {held} : {}), previous, error: t('aiSwitch.notReady', {reason: reason.charAt(0).toUpperCase() + reason.slice(1)})};
}

/** The question's fields for a task that adds them to its own answer (Focus, leads): all of aiNeed's but ok and error; {} when the AI can run. */
export function needFields(storage, options = {}) {
  const {ok: _ok, error: _error, ...fields} = aiNeed(storage, options) || {};
  return fields;
}

/** Called by every switch BEFORE it changes the AI: keeps the AI in use as settings.aiPrevious when it could run, so the answer can name the AI that last worked.
 * An AI held by its kept stop could not run, so it is not kept as the one to go back to; Settings' plan row names that stop too (planTrouble): both on purpose. */
export function keepPrevious(storage, next) {
  const now = inUse(storage.settings());
  if (now && now !== next && !aiTrouble(storage, {refused: true})) storage.saveSettings({aiPrevious: now});
}
