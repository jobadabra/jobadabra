// What the desktop AI changed in this app: the one writer of `settings.desktopAiChanges` (a list the person reads and undoes from, 4/6) and the write-rate cap.
// Spec: docs/superpowers/specs/2026-11-03-desktop-ai-mcp-design.md ("Trust" 2, 3 and 5). Invariants: every accepted write is recorded here before its tool answers; an entry never holds a secret (values are
// cut and the caller passes answers only); the list is capped (the oldest of 200 leave, except an answer written into Your details: markUnconfirmed needs it); an entry is otherwise never removed, only marked undone, so the person can see what happened.
import crypto from 'node:crypto';
import {splitMark} from '../renderer/question-kind.js';

const SETTING = 'desktopAiChanges';
export const MAX_ENTRIES = 200, VALUE_CHARS = 500, WRITES = 60, WINDOW_MS = 10 * 60 * 1000;
const all = storage => (Array.isArray(storage.settings()[SETTING]) ? storage.settings()[SETTING] : []);
const tooLong = value => String(value ?? '').length > VALUE_CHARS;   // Undo compares the whole text, which a cut copy cannot do
/** Why an answer written into Your details (a `home`, lib/desktop-ai-writes.js) has no Undo; also how such an entry is known here, the ones stored by older versions included. */
export const MOVED = 'It moved to Your details; change it there.';
const inDetails = entry => entry.undo === MOVED && !entry.undoneAt;
const cut = value => String(value ?? '').slice(0, VALUE_CHARS);

/** Records an accepted change. entry: {tool, target (the queue key), question, before, after, undo ('' = Undo can restore it, else the plain reason it cannot)}. -> the stored entry {id, at, client, …}. */
export function record(storage, entry, now = new Date()) {
  const stored = {id: crypto.randomBytes(6).toString('hex'), at: now.toISOString(), client: 'Claude Desktop', tool: entry.tool, target: String(entry.target || ''), question: cut(entry.question), before: cut(entry.before), after: cut(entry.after), undo: entry.undo || (tooLong(entry.before) || tooLong(entry.after) ? 'This answer is too long to undo here; change it in Jobadabra.' : '')};
  storage.saveSettings({[SETTING]: [stored, ...all(storage)].filter((each, at) => at < MAX_ENTRIES || inDetails(each))});
  return stored;
}

/**
 * The Profile text with "(new)" after each line of Your details the assistant wrote and the person has not changed since: that section's lines carry no mark of their own (forms read their values
 * as they are), so the form AI would take the assistant's words for the person's. Why (20 Dec 2026): a declaration about the person may rest only on a line they saved (app-core/src/declared-facts.js).
 */
export function markUnconfirmed(storage, text) {
  const words = value => String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const ours = all(storage).filter(inDetails).map(each => words(`${each.question} ${each.after}`)).filter(Boolean);
  const unchanged = line => { const own = words(splitMark(line).text); return ours.some(each => own === each || (each.length > VALUE_CHARS / 2 && own.startsWith(each))); };   // a long answer is kept cut
  return ours.length ? String(text ?? '').split('\n').map(line => (unchanged(line) ? `${line} (new)` : line)).join('\n') : text;
}

/** The changes, newest first. */
export const list = storage => all(storage);

/** One change by id, or null. */
export const find = (storage, id) => all(storage).find(each => each.id === id) || null;

/** Marks a change undone (kept in the list). -> true when it was there and not yet undone. */
export function markUndone(storage, id, now = new Date()) {
  const entries = all(storage);
  const at = entries.findIndex(each => each.id === id && !each.undoneAt);
  if (at < 0) return false;
  storage.saveSettings({[SETTING]: entries.map((each, index) => (index === at ? {...each, undoneAt: now.toISOString()} : each))});
  return true;
}

/**
 * The cap on write calls (accepted or refused, so a looping AI that keeps retrying a refused value is stopped too): at most WRITES in WINDOW_MS per connection. `calls` is the connection's own
 * array of timestamps (the caller keeps it in memory: a restart is a new connection). -> {ok: true} | {ok: false, error}.
 */
export function allowWrite(calls, now = Date.now()) {
  while (calls.length && now - calls[0] >= WINDOW_MS) calls.shift();
  if (calls.length >= WRITES) return {ok: false, error: 'Slow down: that is a lot of changes in a short time. Ask the person to review what you changed in Jobadabra, then continue.'};
  calls.push(now);
  return {ok: true};
}
