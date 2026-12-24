// The person's own words behind each record of What we learned, on this computer only: what they typed, on which form's question. The record holds the general wording; these are never replaced by it.
// Why (owner, 23 Dec 2026): typed answers are "mot-a-mot.. We should interpret that and make in the form of a knowledge", "store somewhere hidden, in the backend"; the person must be able to see what a record came from.
// Invariants: only what the person typed, never an AI's answer; never in a log, a report or an upload (0600, like waiting-answers.js). Guarded by test/unit/main/knowledge-write.test.js.
import fs from 'node:fs';
import {keyOf} from '../renderer/question-filter.js';
import {log} from './log.js';
import {writePrivate} from './private-file.js';

const MOST = 500;
const fileOf = storage => (typeof storage?.path === 'function' ? storage.path('learned-words.json') : '');

/** Every kept source, oldest first: [{topic, label, words, url, at}]. A file that cannot be read is an empty list: the records stand without it. */
export function list(storage) {
  const file = fileOf(storage);
  if (!file || !fs.existsSync(file)) return [];
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).words.filter(each => each.topic && each.words); } catch { return []; }
}

/** The words behind the record `topic`, newest first. */
export const wordsOf = (storage, topic) => list(storage).filter(each => keyOf(each.topic) === keyOf(topic)).reverse();

/** Keeps `items` [{topic, label, words}] typed on the form at `url`; the newest MOST stay. A failed write is logged and changes nothing else: the record is saved already. */
export function keep(storage, items, {url = '', now = Date.now()} = {}) {
  const file = fileOf(storage);
  if (!file || !items.length) return;
  const mine = items.map(({topic, label, words}) => ({topic, label, words, url, at: now})), said = each => `${keyOf(each.topic)}\n${keyOf(each.label)}`, fresh = new Set(mine.map(said));
  try { writePrivate(file, JSON.stringify({words: [...list(storage).filter(each => !fresh.has(said(each))), ...mine].slice(-MOST)})); } catch (error) {
    log('learnings', 'the words behind a record could not be kept', {error: String(error?.message || error).slice(0, 200)});
  }
}

/** Drops the words behind the record `topic`: a deleted record leaves nothing behind on this computer. */
export function forget(storage, topic) {
  const all = list(storage), left = all.filter(each => keyOf(each.topic) !== keyOf(topic));
  if (left.length < all.length) writePrivate(fileOf(storage), JSON.stringify({words: left}));
}
