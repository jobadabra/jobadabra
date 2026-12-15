// The pop-up that invites the person to turn on one feature they have not (owner, 15 Dec 2026: "every day we should popup to enable one more feature"; asked in session sc:
// "Extend the one system (Recommended)"). The app picks the feature and keeps the limits (lib/discovery-popups.js: after an hour of use that day, one a day on the day of the
// hints and connection pop-ups, each at most twice, 14 days apart, the owner's settings from the pack); this file says which features are off, draws it on a quiet screen only,
// and runs the feature's own door: the same as its Suggestions entry, Settings or ⌘K. Words: each feature's Suggestions words (7 languages), job boards its own.
// Invariants: never over another dialog, the setup, the menu tour, a running task or an application; nothing is turned on here, the feature's own door asks as always.
// Guard: test/unit/renderer/discovery-popup.test.js.
import '../../i18n/screens-helpers.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {$} from './core.js';
import {shared} from './shared.js';
import {applyingNow} from './sessions.js';
import {gmailEntries} from '../gmail-offer-words.js';
import {notifyEntries} from '../notify-suggestion.js';
import {hostedEntries} from '../hosted-suggestion.js';
import {connectGmail, refreshGmail, view as gmailView} from './gmail-offer.js';
import {openLinkedinConsent, refreshLinkedin, view as linkedinView} from './linkedin-consent.js';
import {openBoard} from './employers-board.js';
import {isQuiet} from '../discovery-quiet.js';

export const EVERY_MS = 2 * 60_000, FIRST_MS = 60_000;
const setting = id => import('./settings.js').then(({openSetting}) => openSetting(id));
const first = list => list?.[0] || null;
const words = entry => entry && {title: entry.title, text: entry.detail, yes: entry.actions[0].label};

/** Each feature the app may ask about: its glyph, whether it is off now (null: not offered), its words, and its own door. */
export const FEATURES = {
  linkedin: {glyph: 'linkedin', async offered() { await refreshLinkedin().catch(() => {}); return linkedinView.loaded && !linkedinView.on; },
    words: () => ({title: t('helperFlow.linkedinSuggestion'), text: t('helperFlow.linkedinSuggestionDetail'), yes: t('helperFlow.linkedinSignin')}), run: () => openLinkedinConsent({mode: 'turn-on'})},
  gmail: {glyph: 'mail', async offered() { await refreshGmail().catch(() => {}); return !!first(gmailEntries({view: gmailView})); },
    words: () => words(first(gmailEntries({view: {loaded: true, connected: false}}))), run: () => connectGmail()},
  notifications: {glyph: 'bell', offered: () => first(notifyEntries({state: shared.state}))?.state === 'none',
    words: () => { const entry = first(notifyEntries({state: shared.state})); return entry && {title: entry.title, text: entry.detail, yes: t('helperState.openNotifications')}; }, run: () => setting('notify')},
  always_on: {glyph: 'cloud', async offered() {
    const hosted = await window.pilot.hostedState().catch(() => null);
    if (!hosted?.available || hosted.on) return false;
    const [jobs, runs] = await Promise.all([window.pilot.jobs(), window.pilot.runs()]).catch(() => [null, null]);
    this.entry = first(hostedEntries({hosted, jobs, runs: runs || {}}));
    return !!this.entry;
  }, words() { return words(this.entry); }, run: () => setting('hosted')},
  // Known in the app, not here: whether the person added a board of their own yet (lib/discovery-handlers.js).
  job_boards: {glyph: 'globe', offered: () => true, words: () => ({title: t('pagesEmployers.discoverTitle'), text: t('pagesEmployers.discoverText'), yes: t('pagesActivity.addBoard')}), run: () => openBoard()},
};

/** A quiet screen: no dialog open, no setup or tour on screen, no task running, no application filling or queued. */
export const quiet = (doc = document) => isQuiet({dialogOpen: !!doc.querySelector('dialog[open]'), setupShown: !$('wizard')?.hidden, tourShown: !!doc.querySelector('.menu-tour'),
  running: shared.idleSeen === false, applying: applyingNow()});

/** Draws the pop-up for `feature` with `said` ({title, text, yes}); -> a promise of 'accepted' or 'not_now' (×, Esc and Not now are all Not now). */
export function drawPopup(feature, said) {
  const box = el('dialog', 'save-dialog panel-dialog discover-popup'), head = el('div', 'dialog-head'), mark = el('span', 'dialog-icon'), name = el('h2', '', said.title);
  const shut = el('button', 'icon-button'), foot = el('div', 'dialog-foot'), later = el('button', 'secondary', t('helperState.notNow')), yes = el('button', 'primary', said.yes);
  box.dataset.popup = `discover-${feature.replace(/_/g, '-')}`;   // its name in the pop-up counts (renderer/popup-events.js)
  name.id = 'discover-title'; box.setAttribute('aria-labelledby', name.id);
  Object.assign(shut, {type: 'button', title: t('pagesCommon.close')}); shut.setAttribute('aria-label', t('pagesCommon.close')); shut.dataset.close = ''; shut.append(icon('close'));
  later.type = yes.type = 'button'; later.dataset.action = 'not-now'; yes.dataset.action = 'accept';
  mark.append(icon(FEATURES[feature]?.glyph || 'sparkle')); head.append(mark, name, shut); foot.append(later, yes);
  box.append(head, el('p', 'dialog-lead', said.text), foot);
  document.body.append(box);
  return new Promise(resolve => {
    const end = answer => { if (box.open) box.close(); box.remove(); resolve(answer); };
    yes.addEventListener('click', () => end('accepted'));
    for (const node of [later, shut]) node.addEventListener('click', () => end('not_now'));
    box.addEventListener('cancel', event => { event.preventDefault(); end('not_now'); });
    box.showModal();
    yes.focus();
  });
}

let asking = false;
/** One look: which features are off, the app's pick, then the pop-up when the screen is still quiet. */
export async function look(pilot = window.pilot) {
  if (asking || !quiet()) return;
  asking = true;
  try {
    const offered = [];
    for (const [feature, door] of Object.entries(FEATURES)) if (await Promise.resolve(door.offered()).catch(() => false)) offered.push(feature);
    const pick = await pilot.discovery?.({ask: 'pop', offered}).catch(() => null);
    const said = pick && FEATURES[pick.feature]?.words();
    if (!said?.title || !quiet()) return;
    await pilot.discovery({ask: 'popped', feature: pick.feature});
    const answer = await drawPopup(pick.feature, said);
    await pilot.discovery({ask: 'pop-answer', feature: pick.feature, answer}).catch(() => {});
    if (answer === 'accepted') FEATURES[pick.feature].run();
  } finally { asking = false; }
}

/** Starts the looks: the first a minute after the window opens, then every EVERY_MS. Takes and returns nothing; a look that fails waits for the next. */
export function initDiscoveryPopup() {
  setTimeout(() => { void look(); setInterval(() => void look(), EVERY_MS); }, FIRST_MS);
}
