// Our AI and its lines, as the Anthropic API engine (anthropic-api.js) meets them on a Free AI key: before a call, a line already reached (the gate main sets,
// lib/ai-caps.js) stops it at once; a refused call (429/503) is heard. The listeners (main: lib/app-allowance.js) open the top-up dialog or ask the site which line.
// Nothing else here: no retry, no wording. Guard: test/guards/money/ai-caps.test.js.
const listeners = new Set();
let gate = () => null;

export const onRefused = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export const setGate = fn => { gate = typeof fn === 'function' ? fn : () => null; };

// The line reached now -> {capped, message, resetsAt} or null; never throws.
export function capNow() {
  try { return gate() || null; } catch { return null; }
}

// A call refused by the site ({status}) or stopped here by a known line ({status: 429, cap}).
export function heard(error, cap = null) {
  if (!cap && ![429, 503].includes(error?.status)) return;
  for (const listener of listeners) { try { listener({status: error?.status || 429, cap}); } catch { /* a listener never breaks the caller's error */ } }
}

// The user's OWN API key, as the provider answered it: a 401 means "this key does not work", an empty balance means "this key has no credits left"
// (owner, 11 Dec 2026), a good answer means it works. OpenAI says so in a field (a 429 with code insufficient_quota); Anthropic documents a 402 billing_error but its
// Messages API sends a 400 invalid_request_error whose one fixed message says the credit balance is too low (Gitar, #4599): that one provider message is read, no other 400. One owner for that verdict
// (lib/ai-key-health.js listens): every AI step goes through an adapter, so one rejected call tells Settings → Connections and the window, not each card.
const verdicts = new Set();
/** Listens for the user's own key verdicts: listener({engine, apiKey, ok, why}); why: 'refused' | 'credits' when not ok. Returns the stop function. */
export const onKeyVerdict = listener => { verdicts.add(listener); return () => verdicts.delete(listener); };
const tell = verdict => { for (const listener of verdicts) { try { listener(verdict); } catch { /* a listener never breaks the caller's error */ } } };
const LOW_CREDIT = /credit balance is too low/i;
const noCredits = error => error?.status === 402 || error?.type === 'billing_error' || error?.error?.error?.type === 'billing_error'
  || (error?.status === 400 && LOW_CREDIT.test(String(error?.error?.error?.message || '')))
  || (error?.status === 429 && (error?.code || error?.error?.code) === 'insufficient_quota');
/** An adapter's failed call: a 401 means the provider refused the key, an empty balance that it has no credits (other errors say nothing about the key). Never throws. */
export function keyHeard(engine, apiKey, error) {
  if (!apiKey) return;
  if (error?.status === 401) tell({engine, apiKey, ok: false, why: 'refused'});
  else if (noCredits(error) || (engine === 'gemini' && error?.daily)) tell({engine, apiKey, ok: false, why: 'credits'});
}
/** An adapter's good answer with this key: the provider accepts it. Never throws. */
export const keyWorked = (engine, apiKey) => { if (apiKey) tell({engine, apiKey, ok: true}); };

// The person's own plan (Claude Code, Codex), as a real task's call answered: "not logged in" means the plan cannot run until they sign in again (owner, 12 Dec 2026),
// a good answer means it runs. A usage limit is not told: it resets by itself (lib/plan-health.js keeps the verdict).
const planVerdicts = new Set();
/** Listens for plan verdicts: listener({family: 'claude' | 'openai', ok}). Returns the stop function. */
export const onPlanVerdict = listener => { planVerdicts.add(listener); return () => planVerdicts.delete(listener); };
const tellPlan = verdict => { for (const listener of planVerdicts) { try { listener(verdict); } catch { /* a listener never breaks the caller */ } } };
/** A CLI call's answer: its error ({kind}) or none. Never throws. */
export function planHeard(family, error) {
  if (!family) return;
  if (!error) tellPlan({family, ok: true});
  else if (error.kind === 'signed-out') tellPlan({family, ok: false});
}

// Every adapter's final stop (lib/ai/contract.js create): an AiLimit the adapter cannot fall back from (no credit, a refused key, signed out). One owner of what it
// means (lib/ai-paused.js: stop-of.js reads it, a busy AI is never a stop). Owner, 17 Dec 2026: "always, no matter where we are in the app/process ... pop up this problem".
const stops = new Set();
/** Listens for final stops: listener({engine, error}). Returns the stop function. */
export const onStopHeard = listener => { stops.add(listener); return () => stops.delete(listener); };
/** An adapter's call ended on a final AI limit. Never throws. */
export function stopHeard(engine, error) {
  for (const listener of stops) { try { listener({engine, error}); } catch { /* a listener never breaks the caller's error */ } }
}
