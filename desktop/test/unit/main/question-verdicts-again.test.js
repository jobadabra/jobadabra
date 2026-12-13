// When a kept verdict is asked again (lib/question-verdicts.js ensure): a new saved answer, never a caller that did not read the details. Live test of 13 Dec 2026.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {ensure} from '../../../lib/question-verdicts.js';

const FACTS = [{label: 'Phone', value: '+1 555 0100'}];
function rig() {
  let settings = {};
  const storage = {settings: () => settings, saveSettings: next => { settings = {...settings, ...next}; }}, asked = [];
  // The AI played: "When can you start?" means the saved "Notice period"; "Your mobile" is the Phone detail when the details were sent.
  const client = {messages: {create: async request => {
    const text = request.messages[0].content, labels = JSON.parse(text.split('<questions>\n')[1].split('\n</questions>')[0]);
    asked.push(...labels);
    return {content: [{type: 'text', text: JSON.stringify({verdicts: labels.map(label => ({label, verdict: 'reusable', sensitive: false, fact: label === 'Your mobile' && text.includes('Phone') ? 'Phone' : '',
      covered_by: label === 'When can you start?' && text.includes('3 months') ? 'Notice period' : '', value: '', topic: ''}))})}]};
  }}};
  return {asked: () => asked.splice(0), older: () => { for (const each of Object.values(settings.questionVerdicts)) delete each.answers; }, run: (labels, options) => ensure(storage, labels, {...options, ai: {client}})};
}

test('a caller that read neither the details nor the answers asks nothing again and changes no kept verdict', async () => {
  const {asked, run} = rig(), labels = ['Your mobile', 'When can you start?'];
  const {verdicts: first} = await run(labels, {facts: FACTS, answered: [{question: 'Notice period', answer: '3 months'}]});
  assert.equal(asked().length, 2);
  assert.deepEqual((await run(labels, {company: 'Example AG'})).verdicts, first);
  assert.deepEqual(asked(), [], 'the Remember switch costs no call for a judged question');
  await run(labels, {facts: FACTS, answered: [{question: 'Notice period', answer: '3 months'}]});
  assert.deepEqual(asked(), [], 'and the next check has nothing to ask again');
});

test('a question first judged without the details is judged once more when they are read', async () => {
  const {asked, run} = rig();
  await run(['Your mobile'], {});
  asked();
  const {verdicts} = await run(['Your mobile'], {facts: FACTS, answered: []});
  assert.deepEqual(asked(), ['Your mobile']);
  assert.equal(Object.values(verdicts)[0].fact, 'Phone');
});

test('a new saved answer asks the open questions again, once, at most 20 at a time; a settled one is left alone', async () => {
  const {asked, run} = rig(), others = Array.from({length: 30}, (_, i) => `Open question ${i + 1}?`), labels = ['When can you start?', 'Your mobile', ...others];
  await run(labels, {facts: FACTS, answered: []});
  asked();
  const saved = {facts: FACTS, answered: [{question: 'Notice period', answer: '3 months'}]};
  const {verdicts} = await run(labels, saved);
  const again = asked();
  assert.equal(again.length, 20);
  assert.ok(again.includes('When can you start?') && !again.includes('Your mobile'));
  assert.equal(Object.values(verdicts).find(each => each.question === 'When can you start?').covered_by, 'Notice period');
  await run(labels, saved);
  assert.equal(asked().length, 11, 'the rest at the next check');
  await run(labels, saved);
  assert.deepEqual(asked(), [], 'then nothing');
});

test('an open question kept by an older version, with no note of the answers it was judged against, is asked once more', async () => {
  const {asked, run, older} = rig(), labels = ['When can you start?'];
  await run(labels, {facts: FACTS, answered: []});
  older();
  asked();
  const saved = {facts: FACTS, answered: [{question: 'Notice period', answer: '3 months'}]};
  const {verdicts} = await run(labels, saved);
  assert.deepEqual(asked(), labels);
  assert.equal(Object.values(verdicts)[0].covered_by, 'Notice period');
  await run(labels, saved);
  assert.deepEqual(asked(), []);
});
