// Closing a cookie banner, in every frame of a tab (moved out of visit.js, 9 Oct 2026: the apply flow needs it too; Deloitte's application page sat
// behind one). Its words first (free); a banner in another language: the app says what each of the banner's own buttons does
// (desktop/lib/popup-pick.js, by meaning, kept) and closeCookies below takes the least consent; accepting is the last way. The page-side half is
// closeConsent in visit-page.js. Guards: app-core/test (extension consent tests), desktop/e2e/test/consent.test.mjs.
import {apiFor, settings} from './flow.js';
import {noteMove} from './own-moves.js';
import {closeConsent} from './visit-page.js';
import {findPopup} from './popup-page.js';
import {onTop} from './on-top.js';
import {decide} from './log.js';

// A press that closes a layer leaves the tab on the same page. Some closers navigate by script (a button that calls the router: no link or form to see beforehand): the address
// is read before and after, and a press that moved the tab is undone (back) and logged, so the page is never judged as the job's (Duolingo, 13 Oct 2026: "BACK TO HOME" of a layer
// sent the tab to the careers home). Every press below goes through it. Guard: app-core/test/popup-press-stays.test.js.
const MOVED_MS = 900;
const here = url => String(url || '').split('#')[0];
export const pressStays = async (tabId, press, {wait = ms => new Promise(resolve => setTimeout(resolve, ms)), onMoved = () => {}} = {}) => {
  const before = here((await chrome.tabs.get(tabId).catch(() => null))?.url);
  const pressed = await press();
  if (!pressed || !before) return pressed;
  await wait(MOVED_MS);
  const after = here((await chrome.tabs.get(tabId).catch(() => null))?.url);
  if (after && after !== before) { decide('fill', 'popup: the press left the page, went back', {label: String(pressed).slice(0, 40), tab: tabId}); noteMove(tabId); await chrome.tabs.goBack(tabId).catch(() => {}); onMoved(); return ''; }   // onMoved: the app forgets the pick, or the same press is made again on the next look
  return pressed;
};
// cookiesOnly (the application flow): the free word rule only a box that speaks of cookies or tracking, never a privacy or terms box of the form itself.
const STILL_THERE_MS = 1500;   // a closed banner is gone by then; one still listed after it contradicts the answer that was pressed
const inFrames = async (tabId, args = []) => (await chrome.scripting.executeScript({target: {tabId, allFrames: true}, func: closeConsent, args}).catch(() => []))
  .map(frame => frame?.result);
const popupIn = async (tabId, args) => (await chrome.scripting.executeScript({target: {tabId, allFrames: true}, func: findPopup, args}).catch(() => [])).map(frame => frame?.result);
// Any other popup in the way (a newsletter offer, an alert prompt, a chat invitation, a notice nobody's word list knows): found by structure, closed by the
// button the app's AI names (popup-pick.js), never one that agrees, subscribes or sends; no AI answer, nothing pressed. -> the label pressed, or ''.
export const closePopup = async tabId => {
  const seen = (await popupIn(tabId, [{list: true}])).find(found => found?.buttons?.length);
  if (!seen) return '';
  const config = await settings().catch(() => null);
  const choice = config && (await apiFor(tabId, config, '/extension/dismiss-popup', {method: 'POST', body: JSON.stringify(seen)}).catch(() => null))?.button;
  if (!choice) return '';
  const forgetPick = () => apiFor(tabId, config, '/extension/dismiss-popup', {method: 'POST', body: JSON.stringify({...seen, forget: true})}).catch(() => {});
  const pressed = await pressStays(tabId, async () => (await popupIn(tabId, [{press: choice}])).find(Boolean) || '', {onMoved: forgetPick});
  // The page contradicts the kept answer when the same popup is still there after its button: the app forgets it (desktop/lib/kept-decisions.js).
  if (pressed) setTimeout(async () => {
    const still = (await popupIn(tabId, [{list: true}])).find(found => found?.text === seen.text);
    if (still) apiFor(tabId, config, '/extension/dismiss-popup', {method: 'POST', body: JSON.stringify({...seen, forget: true})}).catch(() => {});
  }, STILL_THERE_MS);
  return pressed;
};
// The layer the gate sees (on-top.js: drawn over a control or the page centre, in a dialog or a big fixed layer) is closed through ITS OWN buttons when popup-page.js did not list it
// (a notice with no dialog role and no z-index, a close control the list skipped): the same app pick (popup-pick.js), pressed only if it is a button of that layer. -> the label pressed, or ''.
export const closeLayer = async (tabId, {want = ''} = {}) => {   // want: the fill ladder's repair named this button; pressed only when the app's own pick is the same one
  const run = args => chrome.scripting.executeScript({target: {tabId, frameIds: [0]}, func: onTop, args}).then(rows => rows?.[0]?.result).catch(() => null);
  const layer = await run([]);
  if (!layer?.buttons?.length) return '';
  const config = await settings().catch(() => null);
  const choice = config && (await apiFor(tabId, config, '/extension/dismiss-popup', {method: 'POST', body: JSON.stringify({text: layer.text, buttons: layer.buttons})}).catch(() => null))?.button;
  const forgetPick = () => apiFor(tabId, config, '/extension/dismiss-popup', {method: 'POST', body: JSON.stringify({text: layer.text, buttons: layer.buttons, forget: true})}).catch(() => {});
  return choice && (!want || choice === want) ? pressStays(tabId, async () => (await run([{press: choice}]))?.pressed || '', {onMoved: forgetPick}) : '';
};
export const closePopupOrLayer = async tabId => (await closePopup(tabId)) || closeLayer(tabId);
/**
 * `ask(route, body)`: the app's own answers (the default asks it; a test gives its own). -> the label pressed, or ''.
 * A cookie banner that is left for the person is not handed to closePopup: nothing accepts it behind their back.
 */
export const closeConsentEverywhere = async (tabId, {cookiesOnly = false, ask = null} = {}) => {
  const cookie = await closeCookies(tabId, {cookiesOnly, ask});
  return cookie.pressed || (cookie.left ? '' : closePopup(tabId));
};
const SETTINGS_MS = 3000, STEP_MS = 300;   // a hang guard for the settings layer to draw itself; a switch's own redraw
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
/** One tab's cookie banner: its buttons, what the app's AI says each does (/extension/cookie-buttons, any language), a press, and its switches. */
function bannerOf(tabId, only, ask) {
  const listed = async () => [...new Set((await inFrames(tabId, [{list: true, ...only}])).flatMap(found => (Array.isArray(found) ? found : [])))].slice(0, 40);
  const forget = buttons => ask('/extension/cookie-buttons', {buttons, forget: true});
  // -> {buttons, answered, that(effect): the first button that does it, or ''}
  const read = async buttons => {
    const said = await ask('/extension/cookie-buttons', {buttons}), does = said?.does || {};
    return {buttons, answered: !!said && !said.unanswered && buttons.every(label => does[label]), that: effect => buttons.find(label => does[label] === effect) || ''};
  };
  const press = async ({buttons}, choice, {stays = false} = {}) => {
    const pressed = await pressStays(tabId, async () => (await inFrames(tabId, [{press: choice, ...only}])).find(Boolean) || '', {onMoved: () => forget(buttons)});
    // Still offered after the press: the banner did not close, so the kept answer is dropped (desktop/lib/kept-decisions.js). `stays`: opening the settings leaves it open by design.
    if (pressed && !stays) setTimeout(async () => { if ((await listed()).includes(choice)) forget(buttons); }, STILL_THERE_MS);
    return pressed;
  };
  const switches = async save => (await inFrames(tabId, [{switches: save, ...only}])).reduce((sum, found) => ({seen: sum.seen + (found?.seen || 0), on: sum.on + (found?.on || 0), unread: sum.unread + (found?.unread || 0)}), {seen: 0, on: 0, unread: 0});
  // The settings drew their own buttons: listed again until they differ from the banner's.
  const opened = async before => { for (let waited = 0; ; waited += STEP_MS) { const now = await listed(); if (now.join('|') !== before.join('|') || waited >= SETTINGS_MS) return now; await pause(STEP_MS); } };
  return {listed, read, press, switches, opened};
}
// Every optional switch off (read again after), then saved. -> {pressed} or {left: why}.
async function saveWithout(banner, said) {
  await banner.switches(said.that('save'));   // turns off what is on
  await pause(STEP_MS);
  const {seen, on, unread} = await banner.switches(said.that('save'));
  if (on) return {left: 'switch-stays-on'};
  if (!seen || unread) return {left: 'choices-unread'};   // saving choices nothing here can read could save them switched on
  return {pressed: await banner.press(said, said.that('save')), left: 'not-pressed'};
}
// The settings way: a one-press decline there, else saved with what is optional off. -> {pressed} or {left: why}.
async function declineInSettings(banner, first) {
  if (!await banner.press(first, first.that('settings'), {stays: true})) return {left: 'settings-not-opened'};
  const now = await banner.opened(first.buttons), said = await banner.read(now);
  if (!said.answered) return {left: 'no-answer'};
  if (said.that('decline')) return {pressed: await banner.press(said, said.that('decline')), left: 'not-pressed'};
  return said.that('save') ? saveWithout(banner, said) : {left: 'no-save'};
}
// Why (A253, 23 Dec 2026, met live): a banner with "Manage preferences" and "Allow all" got "Allow all". The least consent first: a decline, else the settings, else closing it. A banner that offers no choice at all is accepted
// (owner, 23 Dec 2026: "Press it (Recommended)"), only when the AI has judged every button. No answer, or a settings way that does not work out: nothing is accepted, the banner is the person's.
// Guard: desktop/integration/extension/cookie-choice.test.mjs.
const gaveUp = new Map();   // tab -> the page whose settings way did not work out: the later looks of a run (consent-sweep.js) do not open its settings again
const closeCookies = async (tabId, {cookiesOnly = false, ask = null} = {}) => {
  const only = cookiesOnly ? {cookiesOnly: true} : {};
  const pressed = await pressStays(tabId, async () => (await inFrames(tabId, [only])).find(Boolean));
  if (pressed) return {pressed};
  const config = ask ? null : await settings().catch(() => null);
  const banner = bannerOf(tabId, only, ask || (async (route, body) => config && apiFor(tabId, config, route, {method: 'POST', body: JSON.stringify(body)}).catch(() => null)));
  const buttons = await banner.listed();
  if (!buttons.length) return {pressed: ''};
  const page = here((await chrome.tabs.get(tabId).catch(() => null))?.url);
  if (page && gaveUp.get(tabId) === page) return {pressed: '', left: true};
  const said = await banner.read(buttons), leastOf = ['decline', 'settings', 'save', 'close', 'accept'].find(effect => said.that(effect));
  if (said.answered && !leastOf) return {pressed: ''};
  const done = !said.answered ? {left: 'no-answer'} : leastOf === 'settings' ? await declineInSettings(banner, said) : leastOf === 'save' ? await saveWithout(banner, said) : {pressed: await banner.press(said, said.that(leastOf)), left: 'not-pressed'};
  if (done.pressed) return {pressed: done.pressed};
  if (said.answered) gaveUp.set(tabId, page);   // no answer may come at the next look
  decide('fill', 'cookie banner: left for the person', {why: done.left, buttons: buttons.length, tab: tabId});
  return {pressed: '', left: true};
};
