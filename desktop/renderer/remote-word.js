// The "Remote jobs" setting (one list of words) as the Locations card's first question: the mode (remote only, on-site or hybrid, both) and where remote work is from.
// The ONE place its words live for the app (the cards, lib/strategy-edit.js, lib/strategy-rebuild.js, lib/strategy-settings.js); the engine reads them in src/my_places.py and
// src/remote_scope.py (tests/unit/sources/test_places_one_home.py holds the No words equal). Owner, 14 Dec 2026: "Location should start with Remote: Yes/No... "My country" can be removed".
// Guarded by test/unit/renderer/remote-word.test.js.
import {countryNames} from './countries.js';

const NO_WORDS = new Set(['no', 'non', 'nein', 'none', 'never', 'off', 'false', 'no remote']);
const COUNTRY_WORDS = new Set(['country', 'my country']);   // their own country, the word before 14 Dec 2026: drawn as the country it means once the engine knows it
const ONLY_WORDS = new Set(['remote only', 'only remote']);
const ANYWHERE_WORDS = new Set(['yes', 'anywhere', 'worldwide']);
export const EUROPE = 'Europe', US = 'United States', HOME = 'Country';
const REGION_WORDS = {europe: EUROPE, emea: EUROPE, eu: EUROPE, 'european union': EUROPE, eea: EUROPE, us: US, usa: US, 'u.s.': US, uk: 'United Kingdom', 'great britain': 'United Kingdom'};
let countries = null;
const pickOf = word => REGION_WORDS[word] || (countries ||= new Map(countryNames('en').map(name => [name.toLowerCase(), name]))).get(word) || '';
const wordsIn = list => (Array.isArray(list) ? list : []).map(value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase());

/** True when one saved or drafted value says No in any of the words src/sources/feeds.py remote_wanted reads. */
export const isNoWord = value => NO_WORDS.has(wordsIn([value])[0]);
/** {mode: 'remote' | 'onsite' | 'both', from: [picks], [] = anywhere} of a saved or drafted "Remote jobs" list, as the engine reads it; null when it says nothing known. */
export function remoteChoiceOf(list) {
  const said = wordsIn(list), has = words => said.some(value => words.has(value)), from = [...new Set(said.map(pickOf).filter(Boolean))];
  if (has(NO_WORDS)) return {mode: 'onsite', from: []};
  if (has(COUNTRY_WORDS)) from.unshift(HOME);
  if (!from.length && !has(ANYWHERE_WORDS) && !has(ONLY_WORDS)) return null;
  return {mode: has(ONLY_WORDS) ? 'remote' : 'both', from};
}
/** The words to save for a choice: ["No"], ["Anywhere"], ["Remote only", "Europe", "Switzerland"]. An older app reads a word it does not know as Yes. */
export const remoteWordsOf = ({mode, from = []}) => (mode === 'onsite' ? ['No'] : [...(mode === 'remote' ? ['Remote only'] : []), ...(from.length ? from : ['Anywhere'])]);
/** The choice after a place is ticked or unticked; none left = anywhere. */
export const withPick = ({mode, from}, pick) => ({mode, from: from.includes(pick) ? from.filter(each => each !== pick) : [...from, pick]});
/** The remote pick a place entry really means, null for a real place: "Emea", "remote europe" → 'Europe', "Worldwide" → '' (anywhere). Such a word typed as a place matches only a
 *  posting that writes it (owner's second picture, 14 Dec 2026). */
export function regionPick(place) {
  const word = wordsIn([String(place ?? '').replace(/^\s*remote\b[\s,(·–-]*/i, '').replace(/[)\s]+$/, '')])[0];
  return ANYWHERE_WORDS.has(word) && word !== 'yes' ? '' : REGION_WORDS[word] === EUROPE ? EUROPE : null;
}
/** The choice once a region word leaves the places: on-site becomes both; a region joins the picked places, worldwide clears them. */
export const withRegion = (now, pick) => ({mode: now.mode === 'onsite' ? 'both' : now.mode, from: pick ? [...new Set([...now.from, pick])] : []});

const WORK_MODES = [['onsite', /\bon-?\s?site\b|\bin[- ]office\b|\bhybrid\b/gi], ['remote', /\b(?:fully )?remote\b/gi]];
const JOINING = /\b(?:only|or|and)\b|[\s,;/&.+-]/gi;
/** The Profile's older "Work mode" text: {modes: ['onsite', 'remote'] it names, plain: true when it says nothing else}. A plain one belongs to this question; "Hybrid, at most 2 office days"
 *  says more, so its row stays a rule of the person's own (preferences-model.js). src/ai/locations.py plain_mode reads the same words (tests/unit/ai/test_score_places_apart.py). */
export function workModeText(text) {
  let rest = String(text || '');
  const modes = WORK_MODES.filter(([, words]) => { const left = rest.replace(words, ' '), found = left !== rest; rest = left; return found; }).map(([mode]) => mode);
  return {modes, plain: !!modes.length && !rest.replace(JOINING, '')};
}
