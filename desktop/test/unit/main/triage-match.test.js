// The check's one match of required questions against saved details (lib/triage-match.js, L2b of #3519): what blocks a simple form from applying automatically, in ONE AI call per check.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {compareReads, matchReads, missingOf} from '../../../lib/triage-match.js';
import {createStorage} from '../../../lib/storage.js';
import {keyOf} from '../../../renderer/question-filter.js';

const FACTS = [{label: 'Phone', value: '+41 79 000 00 00'}, {label: 'Notice period', value: ''}, {label: 'Street', value: 'Rue du Lac 1'}];
const judged = rows => Object.fromEntries(Object.entries(rows).map(([label, verdict]) => [keyOf(label), verdict]));

test('what blocks a form: a Your details fact with no value, a reusable question nothing covers, a private one; what does not: consent, one job\'s, covered, a saved fact', () => {
  const verdicts = judged({
    'Mobile number': {reuse: 'details', fact: 'Phone', sensitive: false},
    'When can you start?': {reuse: 'details', fact: 'Notice period', sensitive: false},
    'Do you speak French?': {reuse: 'reusable', covered_by: '', sensitive: false},
    'Years with Kubernetes?': {reuse: 'reusable', covered_by: 'Years of experience', sensitive: false},
    'Why this company?': {reuse: 'one_job', sensitive: false},
    'I accept the privacy terms': {reuse: 'consent', sensitive: false},
    'Your gender': {reuse: 'reusable', covered_by: '', sensitive: true},
  });
  const labels = ['Mobile number', 'When can you start?', 'Do you speak French?', 'Years with Kubernetes?', 'Why this company?', 'I accept the privacy terms', 'Your gender'];
  assert.deepEqual(missingOf(labels, verdicts, FACTS), {
    missing: [{kind: 'detail', label: 'Notice period', asked: 'When can you start?'}, {kind: 'answer', label: 'Do you speak French?', asked: 'Do you speak French?'}, {kind: 'answer', label: 'Your gender', asked: 'Your gender'}], unjudged: 0, unnamed: 0});
});

test('a choice about this one job, or a consent in a menu, is the person\'s unless a saved answer covers it; the same words in a text box or a tick never block', () => {
  const verdicts = judged({'Did you work here before?': {reuse: 'one_job', sensitive: false}, 'I have read the privacy policy': {reuse: 'consent', sensitive: false}, 'How did you hear about us?': {reuse: 'one_job', covered_by: 'How did you find us?', sensitive: false}, 'Mobile number': {reuse: 'details', fact: 'Phone', sensitive: false}});
  const labels = ['Mobile number', 'Did you work here before?', 'I have read the privacy policy', 'How did you hear about us?'];
  assert.deepEqual(missingOf(labels, verdicts, FACTS, undefined, undefined, [0, 1, 2, 3]).missing.map(item => item.label), ['Did you work here before?', 'I have read the privacy policy']);
  assert.deepEqual(missingOf(labels, verdicts, FACTS).missing, []);
});

// Why (14 Dec 2026, a real form): "Name" is no single fact, so the AI called it a question of the person's own words; the job waited for an answer Your details already had.
test('a label that asks for a contact detail with a value never blocks, whatever the AI called it; an empty one blocks as that detail', () => {
  const verdicts = judged({Name: {reuse: 'reusable', covered_by: '', sensitive: false}}), contactOf = label => (label === 'Name' ? 'First name' : '');
  assert.deepEqual(missingOf(['Name'], verdicts, [{label: 'First name', value: 'Alex'}], contactOf).missing, []);
  assert.deepEqual(missingOf(['Name'], verdicts, [{label: 'First name', value: ''}], contactOf).missing, [{kind: 'detail', label: 'First name', asked: 'Name'}]);
});

test('a question with no verdict is counted as unjudged, never guessed as saved or missing', () => {
  assert.deepEqual(missingOf(['Anything new'], {}, FACTS), {missing: [], unjudged: 1, unnamed: 0});
  assert.deepEqual(missingOf([], {}, FACTS), {missing: [], unjudged: 0, unnamed: 0});
});

test('the same missing detail asked twice by one form is listed once', () => {
  const verdicts = judged({'Start date': {reuse: 'details', fact: 'Notice period', sensitive: false}, 'Earliest start': {reuse: 'details', fact: 'Notice period', sensitive: false}});
  assert.deepEqual(missingOf(['Start date', 'Earliest start'], verdicts, FACTS).missing, [{kind: 'detail', label: 'Notice period', asked: 'Start date'}], 'listed once; the question that asked it is kept so the drawer can queue it');
});

function storage() {
  const made = createStorage(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-')), 'x'), {encrypt: v => v, decrypt: v => v});
  made.saveSettings({telemetry: false});   // the shared label meanings are never asked of the live site (test/no-live-site.mjs)
  return made;
}

test('a whole check is ONE AI call for every new question across its forms, and each form gets its own missing list', async () => {
  const calls = [];
  const verdict = (label, fields) => ({label, verdict: 'reusable', covered_by: '', value: '', topic: label.toLowerCase(), fact: '', asks: '', country: '', sensitive: false, ...fields});
  const client = {messages: {create: async request => {
    calls.push(request);
    return {content: [{type: 'text', text: JSON.stringify({verdicts: [verdict('Mobile number', {fact: 'Phone'}), verdict('Start date', {fact: 'Notice period'}), verdict('Do you speak French?', {})]})}], usage: {}};
  }}};
  const reads = [{url: 'https://a.example/1', questions: ['Mobile number', 'Start date']}, {url: 'https://b.example/2', questions: ['Mobile number', 'Do you speak French?']}, {url: 'https://c.example/3', questions: []}];
  const kept = storage();
  const found = await matchReads(kept, reads, {ai: {client}, facts: FACTS, answered: []});
  assert.equal(calls.length, 1, 'one call for the whole check');
  assert.deepEqual(found['https://a.example/1'].missing, [{kind: 'detail', label: 'Notice period', asked: 'Start date'}]);
  assert.deepEqual(found['https://b.example/2'].missing, [{kind: 'answer', label: 'Do you speak French?', asked: 'Do you speak French?'}]);
  assert.equal('https://c.example/3' in found, false, 'a form with no questions is not matched');
  const again = await matchReads(kept, reads.slice(0, 1), {ai: {client}, facts: FACTS, answered: []});
  assert.equal(calls.length, 1, 'the verdicts are kept (question-verdicts.js): the next check asks the AI nothing for a question judged before');
  assert.equal(again['https://a.example/1'].unjudged, 0);
});

test('with the AI off every question is unjudged and nothing is asked', async () => {
  const found = await matchReads(storage(), [{url: 'https://a.example/1', questions: ['Mobile number']}], {ai: {}, facts: FACTS, answered: []});
  assert.deepEqual(found['https://a.example/1'], {missing: [], unjudged: 1, unnamed: 0});
});

test('a failed judgment is logged with its cause and leaves every question unjudged, never a verdict', async () => {
  const logged = [];
  const client = {messages: {create: async () => { throw new Error('429 rate limited'); }}};
  const found = await matchReads(storage(), [{url: 'https://a.example/1', questions: ['Mobile number']}], {ai: {client}, facts: FACTS, answered: [], log: (...line) => logged.push(line)});
  assert.deepEqual(found['https://a.example/1'], {missing: [], unjudged: 1, unnamed: 0});
  assert.match(JSON.stringify(logged), /429 rate limited/);
});

test('a required box the page gave no question text (only a field id) is counted apart: never judged, never "busy AI"', () => {
  assert.deepEqual(missingOf(['text-3219', 'field_123'], {}, FACTS), {missing: [], unjudged: 0, unnamed: 2});
  assert.deepEqual(missingOf(['text-3219', 'Anything new'], {}, FACTS), {missing: [], unjudged: 1, unnamed: 1});
});

// Why (14 Nov 2026, owner; Canonical's Greenhouse form): "I confirm I did not use AI..." is a consent only the person can give; readiness said "can be filled" while the form still needed them.
test('a required question only the person can answer (an own-words consent, an in-person one) is a to-do, whatever its verdict; a plain privacy consent and a drafted essay are not', async () => {
  const verdicts = judged({
    'I confirm I did not use AI to write this application': {reuse: 'consent', sensitive: false, person_only: true},
    'Can you attend an interview in our office on 3 Dec?': {reuse: 'one_job', sensitive: false, person_only: true},
    'I accept the privacy terms': {reuse: 'consent', sensitive: false, person_only: false},
    'Why this company?': {reuse: 'one_job', sensitive: false},
  });
  const asked = ['I confirm I did not use AI to write this application', 'Can you attend an interview in our office on 3 Dec?', 'I accept the privacy terms', 'Why this company?'];
  assert.deepEqual(missingOf(asked, verdicts, FACTS).missing, [{kind: 'answer', label: asked[0], asked: asked[0], formOnly: true}, {kind: 'answer', label: asked[1], asked: asked[1], formOnly: true}], 'both are answered on the form only (A61)');
  // the real path: the AI's person_only flag survives classify and the kept verdict
  const client = {messages: {create: async () => ({content: [{type: 'text', text: JSON.stringify({verdicts: [
    {label: asked[0], verdict: 'consent', covered_by: '', value: '', topic: 'no ai', fact: '', asks: '', country: '', sensitive: false, person_only: true},
    {label: asked[2], verdict: 'consent', covered_by: '', value: '', topic: 'privacy', fact: '', asks: '', country: '', sensitive: false, person_only: false}]})}], usage: {}})}};
  const found = await matchReads(storage(), [{url: 'https://a.example/1', questions: [asked[0], asked[2]]}], {ai: {client}, facts: FACTS, answered: []});
  assert.deepEqual(found['https://a.example/1'].missing, [{kind: 'answer', label: asked[0], asked: asked[0], formOnly: true}]);
});

// Seen in the staging app (13 Dec 2026): "Phone *" with no phone saved came back as a question in the person's own words; the answers page takes no contact field, so "Answer it" opened nothing.
test('a contact detail the form asks for and Your details lacks is that detail; inside a longer question the verdict decides as before', async () => {
  const labels = ['Phone *', 'How many years of phone sales do you have?'], verdicts = judged({'Phone *': {reuse: 'reusable', covered_by: ''}, 'How many years of phone sales do you have?': {reuse: 'reusable', covered_by: ''}});
  const contactOf = label => (label === 'Phone *' ? 'Phone' : '');
  assert.deepEqual(missingOf(labels, verdicts, [], contactOf).missing, [{kind: 'detail', label: 'Phone', asked: 'Phone *'}, {kind: 'answer', label: labels[1], asked: labels[1]}]);
  assert.deepEqual(missingOf(['Phone *'], verdicts, [{label: 'Phone', value: '+41'}], contactOf).missing, []);
  const asked = [];
  const found = await matchReads(storage(), [{url: 'u', questions: labels}], {facts: [], answered: [], log: () => {}, contactKeys: async (_, given) => { asked.push(...given); return Object.fromEntries(given.map(label => [label, 'phone'])); },
    ai: {client: {messages: {create: async () => { throw new Error('busy'); }}}}});
  assert.equal(found.u.unjudged, 2, 'no verdict: never guessed from a contact word');
  assert.deepEqual(asked, labels);
});

test('readiness checks saved language and experience before asking, and leaves ambiguous or employer-specific answers pending', async () => {
  const kept = storage();
  kept.saveSettings({store: 'sqlite', questionVerdicts: judged({'Do you coach new hires?': {reuse: 'reusable', sensitive: false}})});
  const {openStore} = await import('../../../lib/store/index.js');
  const {addCorrection} = await import('../../../lib/experience-added.js');
  await openStore(kept).page('profile').write('## Languages\n\nFrench: B2');
  await openStore(kept).page('answers').write('## Learned from forms\n\n- Do you coach new hires?: Yes, in onboarding sessions');
  fs.mkdirSync(kept.path('cv'), {recursive: true});
  fs.writeFileSync(path.join(kept.path('cv'), 'cv.json'), JSON.stringify({languages: 'Spanish: C1', skills: 'Python, Go', jobs: [{company: 'Example Studio', roles: [{title: 'Engineer', bullets: []}]}]}));
  addCorrection(kept, 'Built product deployment tooling using Python extensively.');

  const labels = ['Can you work in French at B2?', 'Do you speak Spanish at C1?', 'Have you coached new hires?', 'What is your main development language?',
    'Have you worked for us before?', 'How many years have you used Rust?', 'Have you built product deployment tooling?', 'Do you speak Swedish?'];
  const quotes = ['French: B2', 'Spanish: C1', 'Yes, in onboarding sessions', 'Built product deployment tooling using Python extensively.'];
  const calls = [];
  const client = {messages: {create: async request => {
    calls.push(request);
    const raw = request.messages[0].content.match(/<readiness_evidence>\n(.*)\n<\/readiness_evidence>/);
    const rows = raw ? JSON.parse(raw[1]) : [];
    return {content: [{type: 'text', text: JSON.stringify({verdicts: labels.map((label, at) => ({
      label, verdict: at === 4 ? 'one_job' : 'reusable', topic: '', fact: '', asks: '', country: '', sensitive: false, person_only: false,
      covered_by: '', value: at === 3 ? 'Python' : 'Yes',
      readiness: at === 3 ? 'suggestion' : at < 3 || at >= 6 ? 'direct' : 'unknown',
      source: at === 7 ? 1 : rows.findIndex(row => row.text.includes(quotes[at === 6 ? 3 : at])) + 1,
      quote: at === 7 ? 'Swedish: C1' : quotes[at === 6 ? 3 : at] || '',
    }))})}]};
  }}};
  const reads = [{url: 'https://jobs.example/one', questions: labels, picks: [0, 1, 2, 4]}];
  const parts = {ai: {client}, contactKeys: async () => ({})};
  const [read] = Object.values(await matchReads(kept, reads, parts));
  assert.equal(calls.length, 1);
  assert.deepEqual(read.missing, [
    {kind: 'answer', label: labels[3], asked: labels[3], suggestion: {value: 'Python', source: 'Experience', quote: quotes[3]}},
    {kind: 'answer', label: labels[4], asked: labels[4], formOnly: true},
    {kind: 'answer', label: labels[5], asked: labels[5]},
    {kind: 'answer', label: labels[7], asked: labels[7]},
  ]);
  assert.equal(read.unjudged, 0);
  assert.equal(read.evidenceCovered, true);
  assert.deepEqual((await compareReads(kept, reads, parts))[reads[0].url], read);
  assert.equal(calls.length, 1, 'the same evidence does not need judging again');

  fs.rmSync(path.join(kept.path('cv'), 'cv.json'));
  const updated = (await compareReads(kept, reads, {...parts, ai: {}}))[reads[0].url];
  assert.equal(updated.evidenceCovered, undefined, 'a changed evidence snapshot cannot reuse its old coverage');
  assert.ok(updated.missing.some(item => item.label === labels[1]), 'the removed CV no longer settles Spanish');
  assert.equal(updated.missing.find(item => item.label === labels[3]).suggestion, undefined, 'the stale suggestion is removed');
});
