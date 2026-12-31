// Settings → Data & backup → "On our servers": what the person agreed to keep there, since when, and "Stop and delete" (lib/store-consent.js holds the one record; the site deletes). Shown only while there is a yes, a
// deletion our servers have not confirmed, or (after "Not now", or a deletion) while our servers take a yes: then it asks the one question again (store-consent-ask.js). Invariant: "Deleted" is said only once the site confirmed; until then the line says it is not. Everything on this computer stays. English only, words proposed on 31 Dec 2026: the
// owner has not approved them. Off for everyone with the server store. Guard: test/unit/renderer/store-kept.test.js.
import {el, tile} from '../components.js';
import {askConsent} from '../consent-ask.js';
import {shortDay} from '../date.js';
import {settingDone} from '../setting-save.js';
import {askStore} from '../store-consent-ask.js';

export const CHANGED = 'store-consent-changed';   // sent to `window` by whoever records a yes, so the card is read again
const STAYS = 'Everything on this computer stays.';
export const WORDS = {
  offer: 'If this computer is lost, a copy on our servers brings your data back. Nothing is stored there now.', keep: 'Keep a copy', kept: 'You agreed to a copy on our servers', failed: 'Not saved: our servers did not answer. Nothing is stored. Try again.',
  title: 'On our servers', lead: `What you agreed to keep on our servers. You can stop and delete it any time. ${STAYS}`, name: 'A copy of your data', what: 'Your profile, CV, letters, answers, jobs and applications. Answers to private questions stay on this computer.',
  since: day => `You agreed on ${day}.`, stop: 'Stop and delete', again: 'Try again', cancel: 'Cancel', ask: 'Stop and delete the copy on our servers?',
  text: ['Everything in the copy is deleted from our servers. You can no longer get it back on a new computer.', `${STAYS} Always on is separate: you turn it off on its own card.`],
  waiting: 'Not deleted yet: our servers have not confirmed it. Nothing more is stored. We try again each time the app starts.', deleted: 'Deleted from our servers', stays: STAYS,
  later: 'Not deleted yet: our servers did not confirm it. Press Try again, or leave it: we try again each time the app starts.',
};

/** The line to show. `held`: {at, owed} (lib/store-consent.js held), null while switched off; `open`: our servers take a yes now. -> {line, button}, or null for a card that stays hidden. Pure. */
export function rowOf(held, open = false) {
  if (held?.owed) return {line: WORDS.waiting, button: WORDS.again};
  if (held && !held.at) return open ? {line: WORDS.offer, button: WORDS.keep} : null;
  return held ? {line: [WORDS.what, shortDay(held.at) && WORDS.since(shortDay(held.at))].filter(Boolean).join(' '), button: WORDS.stop} : null;
}

/** Takes the yes back: asks first (not again for a second try), then says what the site confirmed. -> 'deleted' | 'later' | 'none' (cancelled). */
export async function stop({again = false, pilot = window.pilot, ask = askConsent, told = settingDone} = {}) {
  if (!again && await ask({title: WORDS.ask, text: WORDS.text, yes: WORDS.stop, no: WORDS.cancel, even: true}) !== true) return 'none';
  const done = await pilot.storeConsentWithdraw().catch(() => ({ok: false}));
  told(done.ok ? {ok: true} : {ok: false, error: WORDS.later}, {done: WORDS.deleted, body: WORDS.stays, target: done.ok ? null : {card: 'store-kept'}});
  return done.ok ? 'deleted' : 'later';
}

/** Asks the one question again, and says so when our servers did not keep the yes. -> whether there is a yes now. */
export async function keepCopy({pilot = window.pilot, ask = askStore, told = settingDone} = {}) {
  let failed = false;
  const storeConsentGive = async () => { const given = await pilot.storeConsentGive().catch(() => ({ok: false})); failed = !given?.ok; return given; };
  const yes = await ask({pilot: {storeConsentOpen: () => pilot.storeConsentOpen(), storeConsentGive}});
  if (yes || failed) told(yes ? {ok: true} : {ok: false, error: WORDS.failed}, {done: WORDS.kept, target: {card: 'store-kept'}});
  return yes;
}

let card = null, lead = null, line = null, press = null;
/** Reads what is held and draws the card again. */
export async function refresh() {
  const held = await window.pilot.storeConsentHeld().catch(() => null), nothing = !!held && !held.at && !held.owed;
  const row = rowOf(held, nothing && await window.pilot.storeConsentOpen().catch(() => false));
  card.hidden = !row;
  if (!row) return;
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
  words.append(line); row.append(tile('cloud'), words, el('div', 'aon-actions', press));
  lead = el('p', 'muted panel-lead', WORDS.lead);
  card.append(el('div', 'summary-head', el('h3', '', WORDS.title)), lead, row);
  document.getElementById('setting-store').after(card);
  window.addEventListener(CHANGED, refresh);
  refresh();
}
