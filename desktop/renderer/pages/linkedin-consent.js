// LinkedIn jobs on every Find jobs (owner, 31 Oct 2026, spec docs/superpowers/specs/2026-10-31-linkedin-headless-design.md): the ONE consent dialog behind every door (the Settings row, the ask on
// the 1st and 2nd Find jobs press, the Suggestions entry, ⌘K) and the window's copy of the switch's state. A sign-in door asks how (owner, 14 Nov 2026: "Ask, Chrome first"): "Continue" with the
// window way picked opens a Jobadabra window on LinkedIn's own page and the answer comes back when it ends; with the Chrome way picked (only while the extension is connected) it opens the
// extension's own consent page in Chrome instead, and this module watches until the app has the session (lib/linkedin-handlers.js). The window never holds a cookie.
// Invariants: one dialog at a time; the ask is counted when shown, "Not now" only from the ask; the words are renderer/linkedin-words.js. Guard: test/unit/renderer/linkedin-consent.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {$} from './core.js';
import {CONSENT, askOnPress, notOpened, renewCommandOf, signInEnded} from '../linkedin-words.js';
import {NO_PLACE} from '../targets.js';
import {SIGNIN_WAIT_MS} from '../apply-settings-model.js';

export const view = {loaded: false, on: false, signedIn: false, login: 'none', asked: 0, declined: 0, ask: false, hasSession: false, extension: false, easyApply: false, signin: {state: 'ok', why: '', empties: 0}};
// Why (31 Oct 2026, push gate no-circular): startup.js imports the pages that import this module, so it hands its toast in (bindToast) instead of being imported here.
let toast = () => {};
/** Startup gives this module its toast function once; before that a message is dropped, never thrown. */
export const bindToast = fn => { toast = fn; };
let openCard = () => {};
/** Takes the function that opens one Settings card by id (pages/settings.js openSetting), bound once by startup.js because settings.js imports this module; returns nothing. Unbound, the Chrome way's "connect the extension" step only shows its toast. */
export const bindOpenSetting = fn => { openCard = fn; };

/** Read the switch's state from the app; tells the pages (Settings row, Suggestions) when it changed. */
export async function refreshLinkedin() {
  const before = `${view.on}:${view.signedIn}:${view.signin?.state}`;
  Object.assign(view, await window.pilot.linkedinJobsState(), {loaded: true});
  if (before !== `${view.on}:${view.signedIn}:${view.signin?.state}`) window.dispatchEvent(new Event('linkedin-changed'));
  return view;
}
const WATCH_MS = 2000, WATCH_FOR_MS = SIGNIN_WAIT_MS;   // the main side takes the Chrome copy exactly this long (lib/linkedin-session.js WANTED_MS)
const watching = {};   // Gitar on #4380: a second press during a wait shares the running watch (and its answer) instead of returning false at once; one watch per asking switch, so an Easy Apply door never turns LinkedIn jobs on
// The person finishes in Chrome: look every few seconds, for as long as the main side takes the copy (SIGNIN_WAIT_MS), until the one sign-in state leaves 'waiting'. Then, only if its copy was kept,
// the press that asked turns its own switch on (owner, 14 Nov 2026, "Simplify, then reopen (Recommended)": a sign-in turns no switch on by itself). -> true when the asking switch is on.
// Why (Gitar on #4350, #4358): an older kept sign-in is no answer to this press: opening the Chrome way moves the one state to 'waiting' (lib/linkedin-session.js loginOf), so the watch reads that state, never `signedIn` alone; each asking switch has its own watch, so Easy Apply's door never turns LinkedIn jobs on.
function watchUntilSignedIn(wanted) {
  if (watching[wanted]) return watching[wanted];
  watching[wanted] = (async () => {
    const until = Date.now() + WATCH_FOR_MS;
    try {
      await refreshLinkedin().catch(() => {});
      while (Date.now() < until && view.login === 'waiting') {
        await new Promise(done => setTimeout(done, WATCH_MS));
        await refreshLinkedin().catch(() => {});
      }
      if (view.login === 'kept') return wanted === 'easy' ? keptForEasy() : await turnOnKept();
      toast(...signInEnded({reason: 'no-copy'}, view));   // Gitar on #4354, #4385: any ending that is not a kept copy says so, also a wait the window's clock ended a moment before the main side's
      return false;
    } finally { delete watching[wanted]; }   // Gitar on #4385: the shared handle lives until the turn-on and the message are done, so a press in that gap shares them too
  })();
  return watching[wanted];
}

// Why (owner, 14 Nov 2026: "a turn on should focus just on that specific case"): Easy Apply's door keeps the sign-in and turns no LinkedIn jobs switch on; its own flow goes on to its warning and its own turn-on.
function keptForEasy() {
  toast(t('pagesLinkedinServices.savedTitle'), t('pagesLinkedinServices.savedBody'), NO_PLACE.itself, 'good');
  return true;
}

// The default way in: a Jobadabra window on LinkedIn's own sign-in page (lib/linkedin-signin-window.js). The answer comes when the window ends, so no watching is needed.
let signingIn = false;   // Why (independent review, 3 Nov 2026): the dialog is closed while the window is open, so a Find jobs press must not ask again (and count a decline) meanwhile
// `wanted`: 'jobs' (turn LinkedIn jobs on) | 'easy' (Easy Apply's door: no switch here) | 'renew'; the main handler completes this press before replying, with no asking-switch note stored. -> true on success.
async function signInHere(wanted) {
  const renew = wanted !== 'jobs';   // a renewal and Easy Apply's door only keep the sign-in; the main handler turns no switch on for them
  signingIn = true;
  const answer = await window.pilot.linkedinJobsSignIn({turnOn: renew ? undefined : wanted}).catch(() => null);
  signingIn = false;
  await refreshLinkedin().catch(() => {});
  // Why (Gitar on #3914, 12 Nov 2026): a renewal is no "LinkedIn jobs is on" (it was on); the next read that works is what says "renewed", so this only says the copy is saved.
  if (answer?.ok && renew) toast(t('pagesLinkedinServices.savedTitle'), t('pagesLinkedinServices.savedBody'), NO_PLACE.itself, 'good');
  else if (answer?.ok) toast(t('pagesFinalLabels.linkedinOn'), t('pagesAuditSecond.a127'), NO_PLACE.itself, 'good');
  else if (!answer?.ok) toast(...signInEnded(answer, view));
  return !!answer?.ok;
}

// The Chrome way, while the Chrome extension is connected: its own page in Chrome copies the sign-in Chrome already has. -> true when the sign-in arrived (waits for it, except a renewal).
// No extension yet: the Chrome way starts with its install steps (Settings → Connections → Chrome extension, the Apply flow's own route); the person turns LinkedIn on again once it is connected.
function connectChromeFirst() {
  toast(...notOpened({reason: 'missing'}));
  openCard('extension');
  return false;
}
async function turnOnWithChrome(wanted) {
  if (wanted === 'easy' && view.signedIn && view.hasSession) return keptForEasy();   // owner, 14 Nov 2026: never sign in twice; a sign-in already kept is used, Chrome is not opened
  if (wanted === 'jobs' && view.signedIn && view.hasSession) return turnOnKept();
  if (!view.extension) return connectChromeFirst();   // Gitar on #4491: only once Chrome must be opened, so a kept sign-in is still used without the extension
  const opened = await window.pilot.linkedinJobsConnect().catch(() => null);
  if (!opened?.opened) { toast(...notOpened(opened)); return false; }
  toast(t('pagesFinalLabels.finishChrome'), t('pagesAuditPunct.a41'), NO_PLACE.itself, 'info');
  // Why (Gitar on #4265, 14 Nov 2026): Easy Apply's door keeps the sign-in once the copy has come (and turns on no LinkedIn jobs switch), so its flow waits here instead of ending before it. A renewal has nothing to wait for (Gitar on #3914).
  return wanted === 'renew' ? false : watchUntilSignedIn(wanted);
}

let turning = null;
/** Use the kept sign-in: turn the switch on and say so. Presses landing meanwhile share this one turn-on (Gitar on #4387: a double press asked twice and toasted twice). */
function turnOnKept() {
  if (turning) return turning;
  turning = (async () => {
    const answer = await window.pilot.linkedinJobsOn().catch(() => null);
    await refreshLinkedin().catch(() => {});
    if (answer?.ok) toast(t('pagesFinalLabels.linkedinOn'), t('pagesAuditSecond.a127'), NO_PLACE.itself, 'good');
    else toast(...signInEnded(answer || {reason: 'needs-signin'}, view));   // Gitar on #4354: a refused turn-on says so, as the window way does
    return !!answer?.ok;
  })().finally(() => { turning = null; });
  return turning;
}

async function turnOff() {
  await window.pilot.linkedinJobsOff();
  await refreshLinkedin();
  toast(t('pagesFinalLabels.linkedinOff'), t('pagesAuditSecond.a128'), NO_PLACE.itself, 'info');
}

/**
 * Show the consent. mode: 'ask' (Find jobs press), 'turn-on' (Settings, Suggestions, ⌘K), 'manage' (it is on: Keep on / Turn off), 'renew' (#3911: sign in again) or 'easy-apply'
 * (Easy Apply's door: the sign-in alone, pages/easy-apply-consent.js). counts: "Not now" counts as an answer (the ask only).
 * -> a promise that resolves when the dialog closed and what it chose is done: true when LinkedIn jobs turned on (or off for Manage, or the sign-in was kept for a renewal or Easy Apply's door); false when it is already open.
 */
export function openLinkedinConsent({mode = 'turn-on', counts = false} = {}) {
  const words = CONSENT[mode] || CONSENT['turn-on'];   // Why (14 Nov 2026, owner; Gitar on #4393): Easy Apply keeps the shared sign-in when LinkedIn jobs goes off, so Manage no longer warns that it stops
  const shown = showConsent(words, {chrome: !!(words.ways && view.extension)});   // Why (3 Dec 2026, Chrome-first): the flag only picks the Chrome way's note; the way itself is always offered
  if (!shown) return Promise.resolve(false);
  const wanted = mode === 'renew' ? 'renew' : mode === 'easy-apply' ? 'easy' : 'jobs';   // Easy Apply's door signs in for Easy Apply only (owner, 14 Nov 2026: "a turn on should focus just on that specific case")
  return shown.then(async answer => {
    if (answer === 'chrome') return turnOnWithChrome(wanted);
    if (answer === 'default') return mode === 'manage' ? turnOff().then(() => true) : signInHere(wanted);
    if (counts) await window.pilot.linkedinJobsAnswer('not-now').catch(() => {});
    return false;
  });
}

/**
 * The one LinkedIn dialog, filled with `words` ({title, lead, line, yes, no, ways?}) and shown; LinkedIn Easy Apply (pages/easy-apply-consent.js) opens it too.
 * -> a promise of how it closed ('default' = yes (the window way when `ways` is shown), 'chrome' (yes with the Chrome way picked), '' or 'cancel'), or null when it is already open (one dialog at a time).
 */
export function showConsent(words, {chrome = false} = {}) {
  const dialog = $('linkedin-dialog');
  if (dialog.open) return null;
  $('linkedin-title').textContent = words.title;
  $('linkedin-lead').textContent = words.lead;
  $('linkedin-line').textContent = words.line;
  $('linkedin-line-box').hidden = !words.line;
  $('linkedin-yes').textContent = words.yes;
  $('linkedin-no').textContent = words.no;
  const ways = !!words.ways;
  $('linkedin-ways').hidden = !ways;
  if (ways) showWays(words.ways, chrome);
  dialog.returnValue = '';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(ways && dialog.returnValue === 'default' && $('linkedin-way-chrome').checked ? 'chrome' : dialog.returnValue), {once: true});
    dialog.showModal();
  });
}
// The two ways to sign in (renderer/linkedin-words.js WAYS). Chrome is always picked first; without the extension its note says what connecting it takes (connectChromeFirst).
function showWays(ways, chrome) {
  $('linkedin-ways-title').textContent = ways.title;
  $('linkedin-way-chrome-title').textContent = ways.chrome;
  $('linkedin-way-chrome-note').textContent = chrome ? ways.chromeNote : ways.chromeMissing;
  $('linkedin-way-window-title').textContent = ways.window;
  $('linkedin-way-window-note').textContent = ways.windowNote;
  // Why (owner, 3 Dec 2026, after signing in through the window: Google, passkey, 2-step check, LinkedIn's app approval; asked via AskUserQuestion: "Build Chrome-first (Recommended)"):
  // the Chrome way leads even before the extension is connected (its note says what it takes); the window is the fallback.
  $('linkedin-way-chrome').checked = true;
  $('linkedin-way-window').checked = false;
}
/** A toast through the function startup bound (bindToast), for the Easy Apply flow that shares this dialog. */
export const say = (...args) => toast(...args);

let asking = Promise.resolve();
/** Resolves once the question of the last search was answered (at once when it asked nothing). */
export const linkedinAnswered = () => asking;
/** Every Find jobs press calls this when its search has ended (pages/jobs.js runSearch): after the 1st and 2nd one while off, one dialog. Over another open dialog it waits for the next search. */
export function askLinkedinOnPress(why) {
  return (asking = ask(why).catch(() => false));
}
async function ask(why) {
  const mine = await refreshLinkedin().catch(() => null);
  if (!askOnPress(mine, why) || signingIn || document.querySelector('dialog[open]')) return false;
  await window.pilot.linkedinJobsAsked();
  await openLinkedinConsent({mode: 'ask', counts: true});
  await refreshLinkedin().catch(() => {});
  return true;
}

/** The ⌘K command for the switch (pages/nav.js): "Turn on LinkedIn jobs" while off, "Turn off LinkedIn jobs" while on; it opens the same consent as every door. */
export function linkedinCommand() {
  const mode = view.on ? 'manage' : 'turn-on';
  return {label: view.on ? t('pagesLinkedinServices.turnOff') : t('pagesLinkedinServices.turnOn'), hint: t('pagesLinkedinServices.searchLinkedin'), keywords: 'linkedin jobs search background sign in connection', run: () => openLinkedinConsent({mode})};
}

/** The ⌘K command "Renew LinkedIn sign-in" (pages/nav.js) while LinkedIn jobs is on, else null; it opens the renew dialog, the same one the card's Renew opens. */
export const linkedinRenewCommand = () => renewCommandOf(view, () => openLinkedinConsent({mode: 'renew'}));

/** The drawer's "Renew LinkedIn sign-in" on an application LinkedIn's sign-in page ended (pages/session-live.js): the same dialog as ⌘K, or the turn-on one when LinkedIn jobs is off by now. */
export async function renewLinkedin() {
  await refreshLinkedin().catch(() => {});   // Why: an unreadable state still opens a dialog, which says what is wrong itself
  return (linkedinRenewCommand() || linkedinCommand()).run();
}

/** Adds the LinkedIn jobs commands to ⌘K through `add(group, label, hint, keywords, run)` (pages/nav.js): the switch's, then "Renew LinkedIn sign-in" while it is on. */
export function addLinkedinCommands(add) {
  for (const command of [linkedinCommand(), linkedinRenewCommand()]) if (command) add('Settings', command.label, command.hint, command.keywords, command.run);
}
