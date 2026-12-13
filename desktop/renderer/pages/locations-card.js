// Strategy → Locations card, the rows it owns besides the lists (owner, 17 Oct 2026): the relocation choice (Yes / No / Not specified) and the "Custom search
// coverage active" line with Reset to preferences, shown even while Advanced is collapsed. Words and edits: renderer/locations-model.js. Guarded by test/unit/renderer/locations-card.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {getLocale} from '../../i18n/index.js';
import {el} from '../components.js';
import {countryOptions} from '../countries.js';
import {RELOCATION, coverage, relocationNow, remoteNow, resetCoverage} from '../locations-model.js';
import {EUROPE, HOME, US, remoteWordsOf, withPick} from '../remote-word.js';
import {searchSelect} from '../search-select.js';
import {strategyState} from './strategy-state.js';
import {sink} from '../strategy-sink.js';
import {toastMessage} from './startup.js';

// The search-only list is active: say where the crawlers look instead, and offer the one-click way back. Nothing when it is not set.
export function coverageLine(reload) {
  const now = coverage(strategyState.lastStrategy);
  if (!now.active) return null;
  const line = el('div', 'setting-row coverage-line');
  const reset = Object.assign(el('button', 'link', t('pagesStrategy.resetPrefs')), {type: 'button'});
  reset.addEventListener('click', async () => {
    reset.disabled = true;
    const result = await sink.editTargets(resetCoverage(now)).catch(error => ({ok: false, error: error.message}));
    if (!result.ok) { reset.disabled = false; toastMessage(t('pagesStrategy.notReset'), result.error || t('pagesCommon.tryAgain'), {card: 'strategy-locations'}, 'bad'); return; }
    toastMessage(t('pagesStrategy.coverageReset'), t('pagesStrategy.usePlacesAgain'), {card: 'strategy-locations'}, 'good');
    await reload();
  });
  const words = el('div', 'setting-body');
  words.append(el('b', '', t('pagesDynamicProfileReady.m264', {"value1": now.places.join(', ')})), el('span', 'muted small', t('pagesStrategy.placesInstead')));
  line.append(words, reset);
  return line;
}

// Yes / No / Not specified while editing (the draft is edits.relocation); back to the stored mode drops the edit.
export function relocationChoice(redraw) {
  const stored = strategyState.lastStrategy?.relocation || 'unspecified', chosen = relocationNow(strategyState.lastStrategy, strategyState.targetEdits);
  const group = el('div', 'segmented');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', t('pagesCommon.relocation'));
  for (const [value, label] of RELOCATION) {
    const button = el('button', value === chosen ? 'is-active' : '', label);
    button.type = 'button';
    button.setAttribute('aria-pressed', String(value === chosen));
    button.addEventListener('click', () => {
      if (value === stored) delete strategyState.targetEdits.relocation; else strategyState.targetEdits.relocation = {set: value};
      redraw();
    });
    group.append(button);
  }
  return group;
}

// ---------- Remote or on-site, and where remote work is from (owner, 14 Dec 2026: "Location should start with Remote: Yes/No...") ----------
export const REMOTE_MODES = [['remote', () => t('pagesCommon.remoteOnly')], ['onsite', () => t('pagesCommon.remoteOnsite')], ['both', () => t('pagesCommon.remoteBoth')]];
/** The choice's mode in the person's language, as the closed card says it. */
export const modeWords = choice => REMOTE_MODES.find(([mode]) => mode === choice.mode)[1]();
const choiceNow = () => remoteNow(strategyState.lastStrategy, strategyState.targetEdits);
// A pick's words in the person's language: Europe, US, a country; the older "Country" while the engine knows no home country yet.
export const pickWords = pick => (pick === EUROPE ? t('pagesCommon.remoteEurope') : pick === US ? t('pagesCommon.remoteUs') : pick === HOME ? t('pagesCommon.remoteCountry')
  : countryOptions(getLocale()).find(option => option.value === pick)?.text || pick);
/** Where remote work is from, as a list of words in the person's language; no pick = ["anywhere"]. */
export const fromWords = choice => (choice.from.length ? choice.from.map(pickWords) : [t('pagesCommon.remoteAnywhere')]);
function choose(choice, redraw) {
  const same = JSON.stringify(remoteWordsOf(choice)) === JSON.stringify(remoteWordsOf(strategyState.lastStrategy?.remote || {mode: 'both'}));
  if (same) delete strategyState.targetEdits.remote; else strategyState.targetEdits.remote = {set: remoteWordsOf(choice)};
  redraw();
}
/** The first question while editing: three modes; remote work turned on starts from the person's own part of the world. */
export function modeChoice(redraw) {
  const now = choiceNow(), group = el('div', 'segmented');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', t('pagesCommon.remoteQuestion'));
  for (const [mode, words] of REMOTE_MODES) {
    const button = Object.assign(el('button', mode === now.mode ? 'is-active' : '', words()), {type: 'button'});
    button.setAttribute('aria-pressed', String(mode === now.mode));
    button.addEventListener('click', () => {
      const saved = strategyState.lastStrategy?.remote || {}, from = now.mode !== 'onsite' ? now.from : saved.mode === 'onsite' ? saved.suggested || [] : saved.from || [];
      choose({mode, from}, redraw);
    });
    group.append(button);
  }
  return group;
}
/** "Remote from" while editing: Europe, US and Anywhere as toggles, the picked countries as chips, and a list to add a country. */
export function fromChoice(redraw) {
  const now = choiceNow(), box = el('div', 'setting-body'), row = el('div', 'chips');
  const toggle = (words, on, next) => {
    const button = Object.assign(el('button', 'chip-button', words), {type: 'button'});
    button.setAttribute('aria-pressed', String(on));
    button.addEventListener('click', () => choose(next, redraw));
    return button;
  };
  row.append(...[EUROPE, US].map(pick => toggle(pickWords(pick), now.from.includes(pick), withPick(now, pick))), toggle(t('pagesCommon.remoteAnywhere'), !now.from.length, {mode: now.mode, from: []}));
  const picked = now.from.filter(pick => pick !== EUROPE && pick !== US);
  for (const pick of picked) {
    const words = pickWords(pick), chip = el('span', 'chip removable', el('span', '', words)), remove = Object.assign(el('button', 'x', '×'), {type: 'button', title: t('pagesShortSettings.m361', {shownWord: words})});
    remove.setAttribute('aria-label', t('pagesShortSettings.m362', {shownWord: words}));
    remove.addEventListener('click', () => choose(withPick(now, pick), redraw));
    chip.append(remove);
    row.append(chip);
  }
  const add = el('select', ''), pickCountry = el('div', 'remote-add');
  add.append(new Option('', ''), ...countryOptions(getLocale()).filter(option => option.value !== US && !picked.includes(option.value)).map(option => new Option(option.text, option.value)));
  add.addEventListener('change', () => { if (add.value) choose(withPick(now, add.value), redraw); });
  pickCountry.append(add);
  searchSelect(add, {placeholder: t('pagesCommon.remoteAddCountry'), empty: t('pagesCommon.remoteNoCountry')});
  pickCountry.querySelector('input').setAttribute('aria-label', t('pagesCommon.remoteAddCountry'));
  box.append(row, pickCountry);
  const help = now.from.includes(EUROPE) ? t('pagesCommon.remoteEuropeHelp') : now.from.length ? t('pagesCommon.remotePickHelp') : t('pagesCommon.remoteAnywhereHelp');
  box.append(el('p', 'muted small', help));
  return box;
}
