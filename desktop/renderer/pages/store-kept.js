// Settings → Data & backup → "On our servers": what the person agreed to keep there, since when, and "Stop and delete" (lib/store-consent.js holds the one record; the site deletes). Shown only while there is a yes, a
// deletion our servers have not confirmed, or (after "Not now", or a deletion) while our servers take a yes: then it asks the one question again (store-consent-ask.js). Invariant: "Deleted" is said only once the site confirmed; until then the line says it is not. Everything on this computer stays. Words proposed on 31 Dec 2026, in seven languages:
// the owner has not approved them. Off for everyone with the server store. Guard: test/unit/renderer/store-kept.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, tile} from '../components.js';
import {askConsent} from '../consent-ask.js';
import {saidKeptThere} from '../kept-there.js';
import {shortDay} from '../date.js';
import {number as displayNumber} from '../../i18n/format.js';
import {settingDone} from '../setting-save.js';
import {askStore} from '../store-consent-ask.js';
import {offerStore} from '../store-ask-once.js';

export const CHANGED = 'store-consent-changed';   // sent to `window` by whoever records a yes, so the card is read again
const word = (key, values) => t(`pagesServerCopy.${key}`, values);
/** The card's words, each read when it is shown (the display language can change). What they may promise, and when:
 * `offerBack` only once our site offers the restore; `heldBack`: lib/store-push.js brake(), held at least a week, and for as long as none are here at all; `copied`: without "everything", or it would say that the profile and CV are
 * safe too; `stopped`: two words of our site for one thing (jobadabra-web #912); `goes`: Always on off and "Delete our copy of your data" delete everything our servers hold, this copy too (lib/hosted-search.js erase). */
const PLAIN = ['offer', 'offerBack', 'keep', 'kept', 'failed', 'heldBack', 'none', 'title', 'lead', 'name', 'what', 'stop', 'again', 'cancel', 'ask', 'waiting', 'deleted', 'stays', 'goes', 'offAsk', 'allAsk', 'later'];
export const WORDS = Object.defineProperties({
  get stopped() { return {'not trusted': word('stopped'), taken: word('stopped'), restarted: word('stopped'), full: word('full')}; },
  get text() { return [word('askGone'), word('askStays')]; },
  copied: when => word('copied', {when}), since: day => word('since', {day}),
}, Object.fromEntries(PLAIN.map(key => [key, {enumerable: true, get: () => word(key)}])));

/** The line to show. `held`: {at, owed} (lib/store-consent.js held), null while switched off; `open`: our servers take a yes now; `back`: they give the copy back on a new computer now. -> {line, button}, or null for a card that stays hidden. Pure. */
export function rowOf(held, open = false, back = false) {
  if (held?.owed) return {line: WORDS.waiting, button: WORDS.again};
  if (held && !held.at) return open ? {line: back ? WORDS.offerBack : WORDS.offer, button: WORDS.keep} : null;
  return held ? {line: [WORDS.what, shortDay(held.at) && WORDS.since(shortDay(held.at))].filter(Boolean).join(' '), button: WORDS.stop} : null;
}

/** Takes the yes back: asks first (not again for a second try), then says what the site confirmed. -> 'deleted' | 'kept' | 'later' | 'none' (cancelled). */
export async function stop({again = false, pilot = window.pilot, ask = askConsent, told = settingDone, find} = {}) {
  if (await saidKeptThere(WORDS.stop, {pilot, ask, find})) return 'none';
  if (!again && await ask({title: WORDS.ask, text: WORDS.text, yes: WORDS.stop, no: WORDS.cancel, even: true}) !== true) return 'none';
  const done = await pilot.storeConsentWithdraw().catch(() => ({ok: false}));
  if (done.ok && done.kept) return 'kept';   // something agreed to since stayed there: never "Deleted", the card says what is kept
  told(done.ok ? {ok: true} : {ok: false, error: done.left ? word('removedThere') : done.stored ? word('leftThere') : WORDS.later}, {done: WORDS.deleted, body: WORDS.stays, target: done.ok ? null : {card: 'store-kept'}});
  return done.ok ? 'deleted' : 'later';
}

/** How far the copy is, while there is one. `state`: storeCopyState's {stopped, copiedAt}. -> the lines to show, first why new changes do not go. Pure. */
export function stateLines(held, {stopped, copiedAt, progress, failed} = {}, now = Date.now()) {
  if (!held?.at || held.owed) return [];
  if (progress) return [WORDS.stopped[stopped], progress.step === 'sending' ? word('sending', {sent: displayNumber(progress.sent), total: displayNumber(progress.total)}) : word('reading')].filter(Boolean);
  const at = new Date(copiedAt || NaN), time = Number.isNaN(at.getTime()) ? '' : at.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
  const when = at.toDateString() === new Date(now).toDateString() ? word('todayAt', {time}) : word('onAt', {day: shortDay(copiedAt, now), time});
  return [WORDS.stopped[stopped], failed && word('retries'), time ? WORDS.copied(when) : WORDS.none, stopped === 'many gone' && WORDS.heldBack].filter(Boolean);
}

const HELD_MS = 6000;   // only for an app that does not answer at all: main's own read gives up sooner and answers from memory (lib/store-consent.js held)
/** Before something else deletes everything on our servers: asks when that takes the copy too, so nobody loses it unasked, also when it cannot be known whether there is one (no answer within `wait` ms, a
 *  failed read, a site that does not say). `title`, `yes`: that action's own words. -> whether to go on. */
export async function mayGo(title, yes, {pilot = window.pilot, ask = askConsent, wait = HELD_MS, find} = {}) {
  if (await saidKeptThere(title, {pilot, ask, find})) return false;
  let timer;
  const late = new Promise(resolve => { timer = setTimeout(resolve, wait, {unknown: true}); });
  const read = (async () => pilot.storeConsentHeld())().catch(() => ({unknown: true}));   // also a throw on the spot, and a failure after the limit
  const held = await Promise.race([read, late]);
  clearTimeout(timer);
  return !held || !(held.at || held.unknown) || await ask({title, text: WORDS.goes, yes, no: WORDS.cancel, even: true}) === true;
}

/** Asks the one question again, and says so when our servers did not keep the yes. After a yes, whatever is due next follows (each iPhone's question, once each: store-ask-once.js).
 *  -> whether there is a yes now. */
export async function keepCopy({pilot = window.pilot, ask = askStore, told = settingDone, next = from => offerStore(true, {pressed: true, pilot: from})} = {}) {
  let failed = false;
  const storeConsentGive = async () => { const given = await pilot.storeConsentGive().catch(() => ({ok: false})); failed = !given?.ok; return given; };
  const yes = await ask({pilot: {storeConsentOpen: () => pilot.storeConsentOpen(), storeConsentGive}});
  if (yes || failed) told(yes ? {ok: true} : {ok: false, error: WORDS.failed}, {done: WORDS.kept, target: {card: 'store-kept'}});
  if (yes) await next(pilot).catch(() => {});   // not asked: it is due again at the next start
  return yes;
}

/** -> a function that takes a turn at drawing and answers whether it is still the latest: an answer that was overtaken is dropped. */
const turns = () => { let latest = 0; return () => { const mine = ++latest; return () => mine === latest; }; };
const lineTurn = turns();

/** Draws the lines of how far the copy is again whenever a round of copying ends. `held`: () -> what the card last read of the yes (no new request to our site for it), read once the
 *  round's state is in; `draw`(lines). A state that could not be read, or was overtaken, draws nothing. */
export function follow(pilot, held, draw, turn = lineTurn) {
  pilot.onStoreCopied(async () => {
    const still = turn(), state = await pilot.storeCopyState().catch(() => null);
    if (state && still()) draw(stateLines(held(), state), state);
  });
}

let card = null, lead = null, line = null, notes = null, press = null, shown = null;
const drawLines = (lines, {progress} = {}) => notes.replaceChildren(...lines.map(text => el('p', 'small', text)), ...(progress ? [bar(progress)] : []));
/** The shared bar (style.css): sliding while the data is read, filled by what has been sent. */
function bar({step, sent = 0, total = 0}) {
  const track = el('div', 'bar'), fill = el('span');
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-label', WORDS.name);
  if (step === 'sending' && total) { fill.style.width = `${Math.round(sent / total * 100)}%`; track.setAttribute('aria-valuemin', '0'); track.setAttribute('aria-valuemax', String(total)); track.setAttribute('aria-valuenow', String(sent)); }
  else track.classList.add('is-sliding');
  track.append(fill);
  return track;
}
/** Whether the data is on our servers, or going there: then the card is not shown. Why (2 Jan 2027, the owner's Mac): after the move it still said the profile and CV "are not copied yet", beside "Stop and delete". */
export async function dataThere(pilot) {
  try { return !!await pilot.serverDataKept?.() || !!await pilot.moveDataRunning?.(); }   // both read this computer only: being offline changes nothing
  catch { return true; }   // not known: better no card than "Stop and delete" over data that may be only there
}

const cardTurn = turns();
/** Reads what is held and draws the card again. A read that a newer one overtook draws nothing: a move may have started since. */
export async function refresh() {
  const latest = cardTurn(), there = await dataThere(window.pilot);
  if (!latest()) return;
  if (there) { card.hidden = true; return; }
  const held = shown = await window.pilot.storeConsentHeld().catch(() => null), nothing = !!held && !held.at && !held.owed;
  const open = nothing && await window.pilot.storeConsentOpen().catch(() => false);
  const row = rowOf(held, open, open && await window.pilot.restoreOffered().then(offered => offered === true, () => false));
  if (!latest()) return;
  card.hidden = !row;
  if (!row) return;
  const still = lineTurn(), state = await window.pilot.storeCopyState().catch(() => ({}));
  if (still()) drawLines(stateLines(shown, state), state);
  line.textContent = row.line; press.textContent = row.button;
  press.className = row.button === WORDS.stop ? 'danger-outline' : 'secondary';
  lead.hidden = row.button === WORDS.keep;   // it speaks of what they agreed to
}

/** Mounts the card, hidden, after "Your data". */
export function init() {
  const row = el('div', 'aon-row aon-stack'), words = el('div', 'aon-text', el('b', '', WORDS.name));
  card = el('div', 'setting panel'); card.id = 'setting-store-kept'; card.hidden = true;
  line = el('p', 'muted small'); press = el('button', 'danger-outline', WORDS.stop); press.type = 'button';
  press.addEventListener('click', async () => { press.disabled = true; await (press.textContent === WORDS.keep ? keepCopy() : stop({again: press.textContent === WORDS.again})).finally(() => { press.disabled = false; }); refresh(); });
  notes = el('div');
  words.append(notes, line); row.append(tile('cloud'), words, el('div', 'aon-actions', press));
  lead = el('p', 'muted panel-lead', WORDS.lead);
  card.append(el('div', 'summary-head', el('h3', '', WORDS.title)), lead, row);
  document.getElementById('setting-store').after(card);
  window.addEventListener(CHANGED, refresh);
  window.pilot.onMoveData?.(() => refresh());   // a move made while Settings is open
  follow(window.pilot, () => shown, drawLines);
  document.addEventListener('page-opened', event => { if (event.detail === 'settings') refresh(); });   // copied again since
  refresh();
}
