// Before a question is put to the person, everything they saved is read with its meaning (lib/ask-sources.js); What we learned shows only what no source answers. The AI is a stand-in.
// Why (owner, 23 Dec 2026, his screen): salary, SaaS experience and main language stood there as "Missing answer" while Strategy and the CV said them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {answeredBySources, savedLinesFor} from '../../../lib/ask-sources.js';
import {lookUp} from '../../../lib/check-facts.js';
import * as lists from '../../../lib/question-lists.js';
import * as verdicts from '../../../lib/question-verdicts.js';
import {createStorage} from '../../../lib/storage.js';
import {keyOf} from '../../../renderer/question-filter.js';

const SAAS = 'Have you worked in a SaaS or product based company before?', INDUSTRY = 'Which industries would you prefer to work in?', BOARD = 'Do you hold any directorship?', HEALTH = 'Do you have a health condition?';
const GIVEN = {profile: '## Experience\nPlatform Engineer at Acme, a SaaS company', standard: `- ${SAAS}: ❓`, cvFacts: '', cv: null};
const reusable = {reuse: 'reusable', covered_by: '', sensitive: false, person_only: false, asks: ''};
function rig(known) {
  const storage = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-ask-')), 'x'), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({telemetry: false, questionVerdicts: Object.fromEntries(Object.entries(known).map(([label, more]) => [keyOf(label), {question: label, ...reusable, ...more}]))});
  return storage;
}
/** The look-up AI: only the SaaS question rests on a saved line. */
function reader() {
  const asked = [];
  return {asked, client: {messages: {create: async body => {
    const questions = JSON.parse(body.messages[0].content.match(/<questions>\n(.*)\n<\/questions>/s)[1]);
    asked.push(...questions.map(each => each.question));
    return {content: [{type: 'text', text: JSON.stringify({verdicts: questions.map(each => (each.question === SAAS ? {id: each.id, kind: 'plain', lines: ['Platform Engineer at Acme, a SaaS company'], says: 'answered'} : {id: each.id, kind: 'plain', lines: [], says: 'open'}))})}]};
  }}}};
}
const savedFacts = (storage, open, ai) => lookUp(storage, open, {given: GIVEN, client: ai.client});

test('a question a saved source answers is found; one nothing answers, a private one and one only the person can state are not', async () => {
  const storage = rig({[SAAS]: {}, [INDUSTRY]: {}, [BOARD]: {person_only: true}, [HEALTH]: {sensitive: true}}), ai = reader();
  const found = await answeredBySources(storage, [SAAS, INDUSTRY, BOARD, HEALTH], {ai, savedFacts});
  assert.deepEqual([[...found.answered], found.looked], [[SAAS], true]);
  assert.deepEqual(ai.asked.sort(), [SAAS, INDUSTRY].sort(), 'a private question and a statement only they can make never go to this call');
});

test('no AI, or texts that could not be read: nothing is called answered, and it says it did not look', async () => {
  const storage = rig({[SAAS]: {}});
  assert.deepEqual(await answeredBySources(storage, [SAAS], {ai: {}, savedFacts}), {answered: new Set(), looked: false});
  assert.deepEqual(await answeredBySources(storage, [SAAS], {ai: reader(), savedFacts: async () => null}), {answered: new Set(), looked: false});
});

test('a form\'s second sighting is not kept as a question when a source answers it, nor marked as kept', async () => {
  const before = {jobs: [{url: 'https://jobs.example/a', company: 'Alpha', label: ''}]}, storage = rig({[SAAS]: before, [INDUSTRY]: before});
  const ai = reader(), options = {company: 'Beta', url: 'https://jobs.example/b', ai: {}, sourceHas: async labels => (await answeredBySources(storage, labels, {url: 'https://jobs.example/b', ai, savedFacts})).answered};
  for (const each of Object.values(verdicts.cached(storage))) each.v = 9;
  const keep = await verdicts.judge(storage, [SAAS, INDUSTRY], options), kept = verdicts.cached(storage);
  assert.deepEqual([[...keep], [...keep.from.keys()]], [[INDUSTRY], [INDUSTRY]]);
  assert.deepEqual([kept[keyOf(SAAS)].promoted, kept[keyOf(INDUSTRY)].promoted?.company], [undefined, 'Beta']);
});

test('What we learned does not ask what a source answers: it is set aside, not deleted, and the rest still asks', async () => {
  const storage = rig({[SAAS]: {topic: 'saas experience'}, [INDUSTRY]: {topic: 'industries'}}), rows = [SAAS, INDUSTRY].map(question => ({question, key: question}));
  const shown = await lists.openShown(storage, {rows, groups: [], details: [], ai: reader(), savedFacts});
  assert.deepEqual(shown.learned.map(row => row.question), [INDUSTRY]);
  assert.ok(shown.hidden.some(row => row.question === SAAS));
});

test('the next fill gets the saved line; a form that still leaves the question empty puts it to the person', async () => {
  const LINE = 'Platform Engineer at Acme, a SaaS company', storage = rig({[SAAS]: {}}), ai = reader(), on = url => answeredBySources(storage, [SAAS], {url, ai, savedFacts});
  assert.deepEqual([...(await on('https://jobs.example/a')).answered], [SAAS]);
  verdicts.record(storage, [SAAS], {url: 'https://jobs.example/a', company: 'Alpha'});
  assert.deepEqual(savedLinesFor(storage, [SAAS, INDUSTRY], [LINE, 'City: Basel']), [{question: SAAS, lines: [LINE]}]);
  assert.deepEqual(savedLinesFor(storage, [SAAS], ['City: Basel']), [], 'a line since changed is not named');
  assert.ok(!JSON.stringify(verdicts.cached(storage)[keyOf(SAAS)]).includes('Acme'), 'the line is kept as a hash');
  assert.deepEqual([...(await on('https://jobs.example/a')).answered], [SAAS], 'the same form filled again is no second miss');
  assert.deepEqual([...(await on('https://jobs.example/b')).answered], []);
  verdicts.record(storage, [SAAS], {url: 'https://jobs.example/b', company: 'Beta'});
  const shown = await lists.openShown(storage, {rows: [{question: SAAS, key: SAAS}], groups: [], details: [], ai, savedFacts});
  assert.deepEqual(shown.learned.map(row => row.question), [SAAS]);
});

test('the Profile\'s list leaves it out too, and it is asked again once the line it rested on is gone', async () => {
  const storage = rig({[SAAS]: {}, [INDUSTRY]: {}}), groups = [{category: 'x', items: [SAAS, INDUSTRY].map(question => ({question, answer: '', open: true}))}];
  const listed = () => lists.filterGroups(storage, groups).flatMap(group => group.items.map(item => item.question));
  assert.deepEqual(listed(), [SAAS, INDUSTRY]);
  await answeredBySources(storage, [SAAS, INDUSTRY], {ai: reader(), savedFacts});
  assert.deepEqual(listed(), [INDUSTRY]);
  const changed = (store, open, ai) => lookUp(store, open, {given: {...GIVEN, profile: 'City: Basel'}, client: ai.client});
  await answeredBySources(storage, [SAAS], {ai: reader(), savedFacts: changed});
  assert.deepEqual(listed(), [SAAS, INDUSTRY]);
});
