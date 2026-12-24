// What stands behind each record of What we learned, for its tab: the person's own words with the form they were typed on, and the saved lines the last forms' answers quoted (how often a record was used).
// Why (owner, 24 Dec 2026, on the picture of the tab): an open row shows "You wrote" and "On this form"; "used in N forms" only from a real count, else nothing.
// Invariants: read-only, on this computer, for the window only: never in a log, a report or an upload. A form counts by the saved line its answer quoted (lib/answer-chain.js), never by a guess.
// Guard: test/unit/main/learned-sources.test.js.
import {answerChainsFor} from './answer-chain.js';
import * as learnedWords from './learned-words.js';
import {cached} from './question-verdicts.js';
import {keyOf} from '../renderer/question-filter.js';

const filledByUs = field => (field.everFilled || field.outcome === 'filled') && field.won?.quote && !/^you\b/.test(field.won.place || '');

/** {words: {record key: [{label, words, company, at}], newest first}, quotes: [[the saved lines one form's answers quoted], …]}: one list per form of the last 30 days. */
export function learnedSources(storage) {
  const companies = new Map(Object.values(cached(storage)).flatMap(entry => entry?.fills || []).map(fill => [fill.url, fill.company])), words = {};
  for (const {topic, label, words: said, url, at} of learnedWords.list(storage).reverse()) (words[keyOf(topic)] ||= []).push({label, words: said, company: companies.get(url) || '', at});
  const quotes = answerChainsFor(storage).list().map(form => [...new Set(Object.values(form.fields || {}).filter(filledByUs).map(field => field.won.quote))]).filter(list => list.length);
  return {words, quotes};
}

/** The tab's channels: each form label's learning (its evidence chips, renderer/learning-evidence.js) and what stands behind each record. The demo's are fictional (demo/settings.json). */
export function registerLearnedSources({ipcMain, storage, DEMO}) {
  // Why (PR B2b): lib/learnings.js wrote each form label's learning in the verdict cache.
  ipcMain.handle('learnedLabels', () => Object.fromEntries(Object.entries(storage.settings().questionVerdicts || {}).filter(([, entry]) => entry?.learned || entry?.guessed).map(([key, entry]) => [key, entry.learned || entry.guessed])));
  ipcMain.handle('learnedSources', () => (DEMO ? storage.settings().demoLearnedSources || {words: {}, quotes: []} : learnedSources(storage)));
}
