// What the quit pop-up may offer about Always on, and what our servers really say after a "Turn on" whose answer did not arrive (renderer/pages/quit-popup.js; owner, 13 Dec 2026).
// Invariants: nothing is offered that cannot run here; "on" is said only after the site confirmed it; an answer that never came is remembered (`settings.alwaysOnAsked`) and asked again at the next start, so a person
// who quit in between never has Always on running at the site while this computer says it is off. Guard: test/unit/main/quit-always-on.test.js.
import {PAUSE_AFTER_DAYS} from '../shared/app-core/always-on.js';
import * as hosted from './hosted-search.js';
import {turnOnShared} from './hosted-email.js';
import {consented} from './email-consent.js';
import {emailOf} from './notify-channel.js';
import {createPlan} from './plan.js';
import {isTwin} from './twin.js';

const OPEN_MS = 400;      // the pop-up does not wait longer for "are our servers open": a closed site then answers the press itself
const CHECK_MS = 5000;    // how long the second question to the site may take before the answer is "we do not know"
const within = (work, ms, late) => { let timer; return Promise.race([work, new Promise(resolve => { timer = setTimeout(resolve, ms, late); })]).finally(() => clearTimeout(timer)); };

/** How often our servers search for this person: Pro's own interval (the site keeps it between 4 and 24 hours), else 24. */
export function hoursFor(storage, plan = createPlan(storage).state().plan) {
  return plan === 'pro' ? Math.min(24, Math.max(4, Math.floor(hosted.hoursOf(storage).freqHours || 24))) : 24;
}

/** -> {kind: 'on' | 'github' | 'off' | 'setup' | '', hours, days}: '' offers nothing (the twin, a site switched off, a key our servers do not take). 'setup' = no e-mail address yet. */
export async function offerNow(storage, {isOpen = hosted.isOpen} = {}) {
  const kind = kindOf(storage);
  const open = kind === 'off' || kind === 'setup' ? await within(isOpen(storage).catch(() => true), OPEN_MS, true) : true;
  return {kind: open ? kind : '', hours: hoursFor(storage), days: PAUSE_AFTER_DAYS};
}
function kindOf(storage) {
  if (hosted.state(storage).on) return 'on';
  if (hosted.state(storage).ask) return '';   // not known yet (lib/hosted-search.js askAfterImport)
  if (storage.settings().cloud?.repo) return 'github';
  if (isTwin() || !(hosted.canRun(storage) || hosted.canGetKey(storage))) return '';
  return consented(storage) && emailOf(storage) ? 'off' : 'setup';
}

/** The press is on its way: remembered until an answer is known. */
export const asked = (storage, email = '') => storage.saveSettings({alwaysOnAsked: {at: new Date().toISOString(), sent: false, ...(email ? {email} : {})}});
/** The site is told now (lib/hosted-handlers.js hostedOn, after its questions). Until then an Always on found at the site is another computer's, never this press. */
export const sending = storage => { const press = storage.settings().alwaysOnAsked; if (press) storage.saveSettings({alwaysOnAsked: {...press, sent: true}}); };
/** An answer is known: nothing is asked at the next start. Writes only when a press was remembered. */
export const answered = storage => { if (storage.settings().alwaysOnAsked) storage.saveSettings({alwaysOnAsked: null}); };

// What the site holds for this install. 401 and 404 are answers too: no account there, or Always on is switched off there.
async function siteSays(storage, options) {
  const got = await hosted.call(storage, '/api/hosted/schedule', options);
  if (!got.ok) return {known: got.status === 401 || got.status === 404, on: false};
  return {known: true, on: got.schedule?.state === 'on'};
}

/** Asks the site for the real state; when it is on there, this computer takes it over (the address, the profile). -> {known, on, profile}: `known: false` = nobody can say. */
export async function check(storage, {turnOn = turnOnShared, ms = CHECK_MS, ...options} = {}) {
  const said = await within(siteSays(storage, options), ms, {known: false, on: false});
  if (!said.on) return {...said, profile: false};
  if (await hosted.settleAccount(storage, options) === 'unsure') return {known: false, on: false, profile: false};   // whose Always on that is, nobody can say yet
  if (!hosted.state(storage).on && storage.settings().alwaysOnAsked?.sent === false) return {known: true, on: false, profile: false};   // another computer's: taking it over would write over its copy
  if (!hosted.state(storage).on) await within(turnOn(storage, {email: storage.settings().alwaysOnAsked?.email || ''}).catch(() => null), ms, null);
  return {...said, profile: !!hosted.state(storage).copiedAt};
}

/** At start: a press whose answer never came is asked about once more. Not known yet: it stays for the next start. */
export async function settle(storage, options = {}) {
  if (!storage.settings().alwaysOnAsked || isTwin()) return null;
  if (hosted.state(storage).on) { answered(storage); return null; }   // the answer did arrive here
  const said = await check(storage, options);
  if (said.known && said.on === !!hosted.state(storage).on) answered(storage);
  return said;
}
