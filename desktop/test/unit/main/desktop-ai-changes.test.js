// The desktop AI's change list and write cap (lib/desktop-ai-changes.js): what is recorded, that values are cut, that an undone entry stays, and the 60-in-10-minutes cap.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MOVED, detailsFull, markUnconfirmed, record, list, find, markUndone, allowWrite, MAX_ENTRIES, VALUE_CHARS, WRITES, WINDOW_MS} from '../../../lib/desktop-ai-changes.js';
import {fakeStorage} from '../../desktop-ai-fake-storage.js';

const entry = (over = {}) => ({tool: 'answer_question', target: 'row7', question: 'Notice period', before: '❓', after: '3 months (new)', undo: '', ...over});

test('an accepted change is recorded with who made it, newest first, and found by id', () => {
  const storage = fakeStorage();
  const first = record(storage, entry(), new Date('2026-11-03T09:00:00Z'));
  const second = record(storage, entry({question: 'Visa'}), new Date('2026-11-03T09:01:00Z'));
  assert.equal(first.client, 'Claude Desktop');
  assert.equal(first.at, '2026-11-03T09:00:00.000Z');
  assert.deepEqual(list(storage).map(each => each.question), ['Visa', 'Notice period']);
  assert.equal(find(storage, first.id).after, '3 months (new)');
  assert.equal(find(storage, 'nope'), null);
  assert.notEqual(first.id, second.id);
});

test('values are cut, the list is capped, and a change keeps its place when undone', () => {
  const storage = fakeStorage();
  const long = record(storage, entry({after: 'x'.repeat(VALUE_CHARS + 300)}));
  assert.equal(long.after.length, VALUE_CHARS);
  for (let i = 0; i < MAX_ENTRIES + 10; i++) record(storage, entry({question: `q${i}`}));
  assert.equal(list(storage).length, MAX_ENTRIES);
  const mine = list(storage)[0];
  assert.equal(markUndone(storage, mine.id, new Date('2026-11-03T10:00:00Z')), true);
  assert.equal(find(storage, mine.id).undoneAt, '2026-11-03T10:00:00.000Z');
  assert.equal(markUndone(storage, mine.id), false, 'not twice');
  assert.equal(list(storage).length, MAX_ENTRIES, 'undone entries stay in the list');
});

test('the cap: the 61st write call in ten minutes is refused with a plain sentence, and writes are allowed again after the window', () => {
  const calls = [];
  const start = 1_000_000;
  for (let i = 0; i < WRITES; i++) assert.equal(allowWrite(calls, start + i).ok, true, `call ${i + 1}`);
  const refused = allowWrite(calls, start + WRITES);
  assert.equal(refused.ok, false);
  assert.match(refused.error, /Slow down/);
  assert.equal(allowWrite(calls, start + WINDOW_MS + 5).ok, true, 'the first ones aged out');
});

test('the answers in Your details have a limit, and none is dropped while its line is there: a dropped one would turn the line into the person\'s (Claude review on #4991)', () => {
  const storage = fakeStorage();
  record(storage, entry({undo: MOVED, question: 'Visa', after: 'No'}));
  record(storage, entry({undo: MOVED, question: 'Relatives here', after: 'None'}));
  for (let i = 0; i < MAX_ENTRIES; i++) record(storage, entry({question: `q${i}`}));
  assert.equal(list(storage).length, MAX_ENTRIES + 2);
  assert.equal(markUnconfirmed(storage, ''), '');
  assert.equal(list(storage).length, MAX_ENTRIES + 2, 'a page not read drops nothing');
  assert.equal(markUnconfirmed(storage, '- Visa: No'), '- Visa: No (new)');
  assert.deepEqual(list(storage).slice(MAX_ENTRIES).map(each => each.question), ['Visa'], 'the one whose line is gone left');
  assert.equal(markUnconfirmed(storage, '- Visa: No'), '- Visa: No (new)');
  assert.equal(detailsFull(storage), false);
  for (let i = 0; i < MAX_ENTRIES; i++) record(storage, entry({undo: MOVED, question: `d${i}`}));
  assert.equal(detailsFull(storage), true);
});

test('every line of a multiline answer in Your details reads as "(new)", the ones past the shown length too; the person\'s own lines do not (Codex review on #4991)', () => {
  const storage = fakeStorage(), after = `No public office held.\n${'x'.repeat(VALUE_CHARS)}\nNo relatives at the company.`;
  record(storage, entry({undo: MOVED, question: 'Declarations', after}));
  const marked = markUnconfirmed(storage, `- Declarations: ${after}\n- Notice period: 3 months`).split('\n');
  assert.deepEqual(marked.map(line => line.endsWith('(new)')), [true, true, true, false]);
  assert.equal(list(storage)[0].after.length, VALUE_CHARS, 'what the person sees stays short');
});

test('answers the person changed or deleted in Your details stop counting: after the limit, the next answer is taken again (#5015)', () => {
  const storage = fakeStorage();
  for (let i = 0; i < MAX_ENTRIES; i++) record(storage, entry({undo: MOVED, question: `d${i}`}));
  assert.equal(detailsFull(storage), true);
  assert.equal(markUnconfirmed(storage, '- My own line: kept'), '- My own line: kept');
  assert.equal(detailsFull(storage), false);
  assert.equal(list(storage).length, MAX_ENTRIES, 'the history stays: only their count goes');
});

test('a text that lacks the lines marks nothing for good: when they are back they read "(new)" again and count again (Claude review on #5022)', () => {
  const storage = fakeStorage();
  for (let i = 0; i < MAX_ENTRIES; i++) record(storage, entry({undo: MOVED, question: `d${i}`, after: `a${i}`}));
  markUnconfirmed(storage, '- Something else: kept');   // a read without Your details (a stale page, another page)
  assert.equal(detailsFull(storage), false);
  assert.equal(markUnconfirmed(storage, '- d7: a7'), '- d7: a7 (new)', 'the assistant\'s line is still marked');
  const back = Array.from({length: MAX_ENTRIES}, (_, i) => `- d${i}: a${i}`).join('\n');
  markUnconfirmed(storage, back);
  assert.equal(detailsFull(storage), true, 'all lines back: they count again');
});

test('past the 200, an entry that is no longer an answer in Your details leaves the list, as record() does (Claude review on #5022)', () => {
  const storage = fakeStorage();
  const visa = record(storage, entry({undo: MOVED, question: 'Visa', after: 'No'}));
  for (let i = 0; i < MAX_ENTRIES; i++) record(storage, entry({question: `q${i}`}));
  assert.equal(markUndone(storage, visa.id), true);
  markUnconfirmed(storage, '- Visa: No');
  assert.equal(find(storage, visa.id), null, 'an undone entry past the 200 is trimmed');
  assert.equal(list(storage).length, MAX_ENTRIES);
});
