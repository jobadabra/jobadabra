// A form asks for one fact in many wordings: a new answer joins the fact's own line of Availability & compensation instead of standing beside it (A307, 24 Dec 2026).
// A confirmed answer that says something else is never replaced, dropped or merged here. Everyone here is made up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {answer as answerReview} from '../../../lib/details-review.js';
import {history} from '../../../lib/fact-history.js';
import {cached, joinedTo} from '../../../lib/question-verdicts.js';
import * as questions from '../../../lib/questions.js';
import * as sections from '../../../lib/profile-sections.js';
import {createStorage} from '../../../lib/storage.js';
import {openStore} from '../../../lib/store/index.js';

const LONG = 'How long is your notice period?', PAY = 'What salary do you expect in Germany?';
const fresh = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-join-')), storage = createStorage(dir, {encrypt: v => v, decrypt: v => v});
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  storage.saveSettings({store: 'sqlite'});
  return storage;
};
// The AI's fixed answer; `fact`: the label of the saved line it finds the same fact in. It keeps what it was shown.
function ai({fact = '', says = '', home = 'availability', clarity = 'clear', id = null} = {}) {
  const seen = [];
  return {seen, client: {messages: {create: async request => {
    const items = JSON.parse(request.messages[0].content);
    seen.push(items);
    const line = items.find(item => item.saved && item.line.startsWith(`${fact}:`));
    return {content: [{type: 'text', text: JSON.stringify({items: [{id: 'q', home, topic: 'a fact', meaning: 'm', clarity, same_fact: id ?? (fact ? line?.id || '' : ''), says}]})}]};
  }}}};
}
const lines = async storage => (await sections.read(storage)).availability;
const NOTICE = {label: 'Notice period', value: '0 months'};

test('the same fact with the same answer in other words: no second line, and the wording is linked to the fact', async t => {
  const storage = fresh(t), judge = ai({fact: 'Notice period', says: 'same'});
  await sections.save(storage, 'availability', [NOTICE]);
  const done = await questions.remember(storage, LONG, 'None, I can start at once', undefined, {ai: judge});
  assert.deepEqual([done.ok, done.home], [true, 'availability']);
  assert.deepEqual(await lines(storage), [NOTICE]);
  assert.deepEqual(joinedTo(cached(storage), 'Notice period'), [LONG]);
  assert.equal(judge.seen.length, 1, 'one AI call, as before');
  assert.doesNotMatch(await openStore(storage).page('answers').text(), /notice period/i);
});

test('the same fact with another answer: both stay as they are, word for word, and the link is noted for the person to choose', async t => {
  const storage = fresh(t);
  await sections.save(storage, 'availability', [NOTICE]);
  await questions.remember(storage, LONG, '1 month', undefined, {ai: ai({fact: 'Notice period', says: 'other'})});
  assert.deepEqual(await lines(storage), [NOTICE, {label: LONG, value: '1 month'}]);
  assert.deepEqual(joinedTo(cached(storage), 'Notice period'), [LONG]);
});

test('a fact nobody answered yet takes the answer on its own line, whatever the form called it', async t => {
  const storage = fresh(t);
  await questions.remember(storage, LONG, '2 months', undefined, {ai: ai({fact: 'Notice period'})});
  assert.deepEqual(await lines(storage), [{label: 'Notice period', value: '2 months'}]);
  assert.deepEqual(joinedTo(cached(storage), 'Notice period'), [LONG]);
});

test('no word from the AI on the fact, a line it made up, or a fact of its own: saved beside the others as today', async t => {
  for (const judge of [ai(), ai({id: 's99', says: 'same'}), ai({fact: 'Salary expectation', says: ''})]) {
    const storage = fresh(t), pay = {label: 'Salary expectation', value: 'CHF 120,000'};
    await sections.save(storage, 'availability', [pay]);
    await questions.remember(storage, PAY, 'EUR 90,000', undefined, {ai: judge});
    assert.deepEqual(await lines(storage), [pay, {label: PAY, value: 'EUR 90,000'}]);
  }
});

test('a wording that already has a line of its own keeps it: the newer answer replaces that line only', async t => {
  const storage = fresh(t);
  await sections.save(storage, 'availability', [NOTICE, {label: LONG, value: '1 month'}]);
  await questions.remember(storage, LONG, '0 months', undefined, {ai: ai({fact: 'Notice period', says: 'same'})});
  assert.deepEqual(await lines(storage), [NOTICE, {label: LONG, value: '0 months'}]);
});

test('a fact answered while the AI was thinking, or one that could not be read before it, is never replaced', async t => {
  for (const says of ['', 'same']) {
    const storage = fresh(t), judge = ai({fact: 'Notice period', says}), ask = judge.client.messages.create;
    if (says) await sections.save(storage, 'availability', [{label: 'Notice period', value: '3 months'}]);
    judge.client.messages.create = async request => { const reply = await ask(request); await sections.save(storage, 'availability', [NOTICE]); return reply; };
    await questions.remember(storage, LONG, '2 months', undefined, {ai: judge});
    assert.deepEqual(await lines(storage), [NOTICE, {label: LONG, value: '2 months'}]);
    assert.deepEqual(joinedTo(cached(storage), 'Notice period'), []);
  }
});

test('Answer once joins too, and the open question leaves the page; prose, another section and a busy AI stay as today', async t => {
  const storage = fresh(t), page = openStore(storage).page('answers');
  await sections.save(storage, 'availability', [NOTICE]);
  await page.write(`## Common questions\n- ${LONG}: ❓\n- Which languages do you speak?: ❓\n- Anything else?: ❓\n`);
  const open = async question => (await questions.list(storage)).find(each => each.question === question).key;
  assert.equal((await questions.answer(storage, await open(LONG), 'none', undefined, null, {ai: ai({fact: 'Notice period', says: 'same'})})).home, 'availability');
  assert.equal((await questions.answer(storage, await open('Which languages do you speak?'), 'German B2', undefined, null, {ai: ai({fact: 'Notice period', says: 'same', home: 'languages'})})).home, 'languages');
  assert.deepEqual(await questions.answer(storage, await open('Anything else?'), 'Dear team', undefined, null, {ai: ai({fact: 'Notice period', says: 'same', clarity: 'prose'})}), {ok: true});
  assert.deepEqual([await lines(storage), (await sections.read(storage)).languages], [[NOTICE], [{label: 'Which languages do you speak?', value: 'German B2'}]]);
  assert.match(await page.text(), /Anything else\?: Dear team/);
  assert.doesNotMatch(await page.text(), /notice period/i);
});

test('the review of Your details joins the same way', async t => {
  const storage = fresh(t);
  await openStore(storage).page('profile').write(`## Other\n- ${LONG}: ❓\n\n## ${sections.SECTIONS.availability}\n- Notice period: 0 months\n`);
  const done = await answerReview(storage, `details:open:${JSON.stringify({page: 'profile', label: LONG})}`, 'none', {ai: ai({fact: 'Notice period', says: 'same'})});
  assert.equal(done.ok, true);
  assert.deepEqual(await lines(storage), [NOTICE]);
  assert.doesNotMatch(await openStore(storage).page('profile').text(), /How long/, 'the open question left the page');
});

test('a write that does not read back loses nothing: the answer stays on the line that asked, and no wording is noted', async t => {
  const storage = fresh(t), page = openStore(storage).page('profile');
  await page.write(`## Other\n- ${LONG}: ❓\n`);
  const done = await answerReview(storage, `details:open:${JSON.stringify({page: 'profile', label: LONG})}`, '2 months', {ai: ai({fact: 'Notice period'}), save: async () => []});
  assert.deepEqual([done.ok, joinedTo(cached(storage), 'Notice period')], [true, []]);
  assert.match(await page.text(), /How long is your notice period\?: 2 months/);
});

test('no answer is ever lost: after every way an answer can land, each value given stands on a line or in the history', async t => {
  const storage = fresh(t), given = [], held = async () => [...(await lines(storage)), ...history(storage)].map(each => each.value);
  const give = async (question, value, says) => {
    await questions.remember(storage, question, value, undefined, {ai: ai({fact: 'Notice period', says})});
    given.push(value);
    const now = await held();
    for (const each of given) assert.ok(now.includes(each), `"${each}" is gone after "${question}: ${value}"`);
    assert.equal(now.length, given.length, `one place each after "${question}: ${value}"`);
  };
  await give(LONG, '2 months', '');                          // the empty fact takes it
  await give('Kündigungsfrist?', 'Zwei Monate', 'same');     // says the same: no line of its own
  await give('Your notice?', '1 month', 'other');            // another answer: beside it
  await give('Your notice?', '3 weeks', 'other');            // the same wording again: the newer one takes the line
  await give('Notice period', '6 weeks', '');                // the fact itself answered again
  assert.deepEqual(await lines(storage), [{label: 'Your notice?', value: '3 weeks'}, {label: 'Notice period', value: '6 weeks'}]);
  assert.deepEqual(history(storage).map(({question, value, fact}) => [question, value, fact]), [['Kündigungsfrist?', 'Zwei Monate', 'Notice period'], ['Your notice?', '1 month', 'Your notice?'], ['Notice period', '2 months', 'Notice period']]);
});

test('a very long question is compared with its answer still in sight', async () => {
  const {candidates} = await import('../../../lib/fact-join.js');
  assert.match(candidates([{label: 'Why '.repeat(400), value: '2 months'}])[0].line, /: 2 months$/);
});
