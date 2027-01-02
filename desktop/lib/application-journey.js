// Where an application stands, owned in ONE place (spec: docs/superpowers/specs/2026-10-10-application-journey.md). A pure reducer: a session's
// journey fields and one event in, the fields to change out. terminals.js applies the result (noteStuck, clearStuck, setStage, setAccount call it);
// nothing else writes these fields. Screens read them (renderer/session-state.js) and `journeyStep` names the one step they add up to.
// Guards: test/unit/main/application-journey.test.js (each invariant), test/unit/main/journeys.test.js (the scenarios of docs/flows/applying.md as event sequences).
//
// Invariants (each has a test; change one only with the owner, and say so in the commit):
//  1. A finished application (outcome set) never changes step.
//  2. 'no-form' never lands on an application already at the account step: the report came from a tab it has left (the posting behind its
//     sign-in tab); the card must not say "can't reach the form" over a sign-in page (10 Oct 2026).
//  3. Once stuck at the account step, only a new need changes it; a later 'no-form' or 'incomplete' does not.
//  4. 'incomplete' (a fill that put nothing in) is cleared only by clearStuck, which session-flow.js calls when something is filled (c1a2fcc).
//  6. The account record (accountTerms: at most 3 terms the extension accepted, once each; accountCode: a code from the mail was typed) only grows, from fixed facts, on a running application (10 Oct 2026).
//  5. Fields come from fixed values: stuck in STUCK, stage in STAGES, accountState in ACCOUNT_STATES, accountStep in ACCOUNT_STEPS; a need is a label of at most 80 characters.
//  8. 'stopped' (the person pressed Stop: event 'stop') is not a reason a page reports: no stuck report changes it, only clear-stuck (the next fill's report, a reopen) does.
//  7. 'email' (the posting asks for the application by email, the need is its address) 'told' (the page tells the person what to do: a call, a visit, a closed notice; the need is the page's own sentence) and 'other' (the ladder ended with no usable answer: the need is the fixed label "how to apply is unclear", never page text) and 'site_broken' (an error page or one that could not be read, loaded again first; the need is the extension's fixed sentence with the status) are reported like 'no-form': never over the account step (invariants 2 and 3 hold for them too), a later 'no-form' does not replace them, a later 'incomplete' does (10 Oct 2026).

export const STUCK = ['account', 'incomplete', 'no-form', 'email', 'told', 'other', 'site_broken', 'ai_stopped'];   // ai_stopped: the AI cannot answer at all (lib/ai/stop-of.js)
// The app's own reasons, never sent by the extension (its list stays STUCK's): browser = Continue refused, the hidden browser did not answer (A331, lib/fill-again.js).
export const APP_STUCK = ['browser'];
export const STOPPED = 'Stopped by you. Press Reopen form to fill it again.';   // invariant 8: the person's Stop (lib/stop-all.js) sets stuck to 'stopped': not a reason a page can report (STUCK), so no report changes it; only clear-stuck does (a fill's report, a reopen)
export const INFORM = ['email', 'told', 'other', 'site_broken'];   // the page itself says what to do, or the site is broken: nothing for Claude to finish
export const STAGES = ['account', 'form', 'window'];   // window: an earlier version moved the form into a visible browser of its own; read only
export const ACCOUNT_STATES = ['created', 'confirm', 'exists', 'refused'];
export const ACCOUNT_STEPS = ['sign_in', 'sign_up'];
export const STEPS = ['posting', 'account', 'confirm', 'form', 'ended'];

// What a session stuck before its form needs, by reason (journeyStep): the extension's words where it sent some.
const POSTING_NEEDS = {email: needs => `Send your application to ${needs}`, other: () => 'Jobadabra could not tell how to apply: open the page',
  told: needs => `The page says: ${needs}`, site_broken: needs => needs || BROKEN, 'no-form': () => 'The extension can\'t reach the form'};
const AI_STEP = {form: 'form', account: 'account'};   // an AI stop keeps the step the session was at (Claude review of #4808)
export const AI_STOPPED = 'The AI cannot answer: fix it in Settings → Connections → AI, then press Fill again';
const BROKEN = 'The site did not answer: try again later';   // site_broken with no sentence from the extension (an older one)
// Why (#3408, 12 Nov 2026): a Chrome form's "What happened" is derived, so what clear-stuck wipes (the Stop) and a Reopen form press were gone from it; they are kept here as `earlier`, newest last.
const EARLIER_KEEP = 6;
const addEarlier = (session, what, at) => [...(session.earlier || []), {at: String(at || ''), what}].slice(-EARLIER_KEEP);
const label = needs => String(needs || '').replace(/\s+/g, ' ').trim().slice(0, 80);
const noteFor = (why, need) => (why === 'email' && need ? `Send your application to ${need}` : why === 'told' && need ? `The page says: ${need}` : why === 'other' ? 'Jobadabra could not tell how to apply: open the page' : why === 'site_broken' ? need || BROKEN : need ? `Needs you: ${need}` : why === 'account' ? 'This site needs an account' : 'The extension can\'t reach the form');

/** Only explicit user provenance may attribute a Stop to the person; legacy or unclassified events stay neutral. */
const stopSource = source => ['user', 'browser'].includes(source) ? source : 'unknown';
const stopNote = source => source === 'user' ? STOPPED : `${source === 'browser' ? 'Chrome stopped the extension.' : 'The extension stopped.'} Press Reopen form to fill it again.`;

// The stuck reason ends: its fields go, and a cleared Stop stays as history (#3408); null when nothing was stuck.
function clearStuck(session, at) {
  if (!session.stuck) return null;
  const stopped = session.stuck === 'stopped' ? {earlier: addEarlier(session, session.stopSource === 'user' ? 'stopped' : 'stopped-other', at)} : {};
  return {set: {stuck: '', accountNeeds: '', note: 'Form open in Chrome', ...stopped}, result: true};
}

// What the person did to a form session, whatever step it was at; null: nothing changes.
const PERSON = {
  // Stop holds globally; attribution comes only from the trigger.
  stop: (session, {source}) => (session.kind !== 'form' || session.stuck === 'stopped' ? null : {set: {stuck: 'stopped', stopSource: stopSource(source), note: stopNote(source), accountNeeds: ''}, result: true}),
  // Their Send in their own Chrome (ms), kept until something says how it ended; 0: it is settled, or the page refused it.
  sent: (session, {at}) => (session.kind !== 'form' || (session.sentAt || 0) === at ? null : {set: {sentAt: at}, result: true}),
};

// -> {set: {field: value} to apply (empty: nothing changed), result: what the old terminals function returned}.
export function journey(session, event) {
  const none = {set: {}, result: false};
  if (!session) return none;
  if (event.type === 'clear-stuck') return clearStuck(session, event.at) || none;   // no outcome guard: a submitted form that was stuck still loses its stale "needs you"
  if (session.outcome) return none;   // invariant 1
  if (event.type === 'reopened') return {set: {earlier: addEarlier(session, 'reopened', event.at)}, result: true};   // Reopen form opened a new tab (session-handlers.js sessionReopen)
  if (event.type === 'stage') {
    const stage = STAGES.includes(event.stage) ? event.stage : '';
    if (!stage || (session.stage === stage && (!event.host || session.accountHost === event.host))) return none;
    return {set: {stage, ...(stage === 'account' && event.host ? {accountHost: event.host} : {})}, result: true};
  }
  if (event.type === 'account') {
    if (!ACCOUNT_STATES.includes(event.state) || session.accountState === event.state) return none;
    return {set: {accountState: event.state}, result: true};
  }
  if (event.type === 'account-fact') {   // invariant 6: what the extension did on the account page, kept as the card's record
    if (event.fact === 'code') return session.accountCode ? none : {set: {accountCode: true}, result: true};
    const text = event.fact === 'terms' ? label(event.text) : '';
    const have = Array.isArray(session.accountTerms) ? session.accountTerms : [];
    return !text || have.includes(text) || have.length >= 3 ? none : {set: {accountTerms: [...have, text]}, result: true};
  }
  if (Object.hasOwn(PERSON, event.type)) return PERSON[event.type](session, event) || none;
  if (event.type === 'stuck') {
    if (session.kind !== 'form' || !(STUCK.includes(event.why) || APP_STUCK.includes(event.why)) || session.stuck === 'stopped') return none;   // invariant 8
    const why = event.why, need = why === 'other' ? 'how to apply is unclear' : label(event.needs), note = noteFor(why, need), set = {};
    const step = ACCOUNT_STEPS.includes(event.accountStep) ? event.accountStep : '';   // the AI's page type: only these two change the wording
    if (why === 'account' && step && session.accountStep !== step) set.accountStep = step;
    if (why === 'no-form' && INFORM.includes(session.stuck)) return {set, result: false};   // invariant 7
    if ((why === 'no-form' || INFORM.includes(why)) && (session.stage === 'account' || session.stuck === 'account')) return {set, result: false};   // invariants 2, 3
    if (session.stuck === why) {   // reported again: only a new need changes anything
      if (!need || session.note === note) return {set, result: false};
      return {set: {...set, note, accountNeeds: need}, result: true};
    }
    if (session.stuck === 'account') return {set, result: false};   // invariant 3
    Object.assign(set, {stuck: why, note});
    if (why === 'account') Object.assign(set, {stage: 'account', accountHost: event.host || session.accountHost || ''});
    if (why === 'account' || why === 'incomplete' || INFORM.includes(why)) set.accountNeeds = need;
    return {set, result: true};
  }
  return none;
}

// The one step the fields add up to (what a card leads with); `needs` is what only the person can do now.
export function journeyStep(session) {
  if (!session) return {step: 'posting', needs: ''};
  if (session.outcome) return {step: 'ended', needs: ''};
  const needs = session.accountNeeds || '';
  if (session.stuck === 'stopped') return {step: session.stage === 'form' ? 'form' : session.stage === 'account' ? 'account' : 'posting', needs: session.note || stopNote()};
  if (session.stuck === 'ai_stopped') return {step: AI_STEP[session.stage] || 'posting', needs: AI_STOPPED};   // the AI line says which AI and why (lib/ai-paused.js)
  if ((session.stage === 'form' || session.stage === 'window') && session.stuck !== 'account') return {step: 'form', needs: session.stuck === 'incomplete' ? needs : ''};
  if (session.accountState === 'confirm') return {step: 'confirm', needs};
  if (session.stage === 'account' || session.stuck === 'account' || session.accountState) return {step: 'account', needs};
  return {step: 'posting', needs: POSTING_NEEDS[session.stuck]?.(needs) ?? ''};
}
