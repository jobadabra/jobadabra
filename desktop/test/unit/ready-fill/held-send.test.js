// What the page says after a Send on a form our server keeps open (ready-fill/held-send.mjs confirmationOf), on a stand-in page: never read from the page before the send, nor from the error an earlier Send left there.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {confirmationOf} from '../../../ready-fill/held-send.mjs';

// `reads`: what each look at the page gives, the last one from then on; an Error is a page that is changing.
function pageOf(reads) {
  const frame = {isDetached: () => false, url: () => 'https://jobs.example.test/apply', evaluate: async () => { const read = reads.length > 1 ? reads.shift() : reads[0]; if (read instanceof Error) throw read; return {title: '', headings: [], inputs: 1, loaded: true, opened: 1, ...read}; }};
  return {page: {waitForLoadState: async () => {}, mainFrame: () => frame}, frame};
}
const SAYS = {thanks: {confirmation: true, botCheck: false}, form: {confirmation: false, botCheck: false, after: 'form'}, error: {confirmation: false, botCheck: false, after: 'form', missing: ['Phone']}};
const read = async (reads, options = {}) => { const {page, frame} = pageOf(reads), judged = []; const said = await confirmationOf(page, frame, {client: {}, againMs: 0, settleMs: 1000, judge: async (_, seen) => { judged.push(seen.text); return SAYS[seen.text]; }, ...options}); return {said, judged}; };

test('the page before the send is not its answer, also while the browser is changing pages', async () => {
  const {said, judged} = await read([{text: 'form', opened: 5}, new Error('Execution context was destroyed'), {text: 'form', opened: 9, loaded: false}, {text: 'thanks', opened: 9}], {was: 5});
  assert.deepEqual([said.confirmed, judged], [true, ['thanks']]);
});

test('an error left by the Send before, or a form whose answer comes a moment later, is read again', async () => {
  for (const first of ['error', 'form']) {
    const {said, judged} = await read([{text: first}, {text: 'thanks'}]);
    assert.deepEqual([said.confirmed, said.missing, judged], [true, [], [first, 'thanks']]);
  }
  const {said, judged} = await read([{text: 'error'}]);
  assert.deepEqual([said.missing, judged], [['Phone'], ['error']], 'the same page is not judged twice');
});

test('a page that cannot be read says nothing, not even that a check is gone', async () => {
  const {said} = await read([new Error('gone')], {settleMs: 0});
  assert.deepEqual(said, {confirmed: false, check: false, known: false, after: '', missing: []});
});
