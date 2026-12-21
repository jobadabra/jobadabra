// The check's one match of required questions against saved details (lib/triage-match.js, L2b of #3519): what blocks a simple form from applying automatically, in ONE AI call per check.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {matchReads, missingOf} from '../../../lib/triage-match.js';
import {createStorage} from '../../../lib/storage.js';
import {keyOf} from '../../../renderer/question-filter.js';
import {askedOf, consentCovered, consentMatch, consentRead, modeOfRead} from '../../../renderer/apply-triage-mode.js';
import {readFromLook} from '../../../lib/triage-read.js';
import {requiredQuestions} from '../../../../extension/triage-look.js';
import {fillSettingsRoute} from '../../../lib/fill-settings.js';
import {mayAcceptConsents, readFillSettings, withValues} from '../../../../extension/fill-settings.js';

const FACTS = [{label: 'Phone', value: '+41 79 000 00 00'}, {label: 'Notice period', value: ''}, {label: 'Street', value: 'Rue du Lac 1'}];
const judged = rows => Object.fromEntries(Object.entries(rows).map(([label, verdict]) => [keyOf(label), verdict]));

test('what blocks a form: a missing detail, a reusable question nothing covers, an unverified consent or a private question', () => {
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
  assert.deepEqual(consentMatch(missingOf(labels, verdicts, FACTS), {}), {
    consents: [{label: 'I accept the privacy terms', ordinary: false}],
    missing: [{kind: 'detail', label: 'Notice period', asked: 'When can you start?'}, {kind: 'answer', label: 'Do you speak French?', asked: 'Do you speak French?'}, {kind: 'answer', label: 'Your gender', asked: 'Your gender'}, {kind: 'answer', label: 'I accept the privacy terms', asked: 'I accept the privacy terms', formOnly: true}], unjudged: 0, unnamed: 0});
});

test('a choice about this one job needs a saved answer; a privacy acknowledgment stays with the person on any control', () => {
  const verdicts = judged({'Did you work here before?': {reuse: 'one_job', sensitive: false}, 'I have read the privacy policy': {reuse: 'consent', sensitive: false}, 'How did you hear about us?': {reuse: 'one_job', covered_by: 'How did you find us?', sensitive: false}, 'Mobile number': {reuse: 'details', fact: 'Phone', sensitive: false}});
  const labels = ['Mobile number', 'Did you work here before?', 'I have read the privacy policy', 'How did you hear about us?'];
  const pending = match => consentMatch(match, {}).missing.map(item => item.label);
  assert.deepEqual(pending(missingOf(labels, verdicts, FACTS, undefined, undefined, [0, 1, 2, 3])), ['Did you work here before?', 'I have read the privacy policy']);
  assert.deepEqual(pending(missingOf(labels, verdicts, FACTS)), ['I have read the privacy policy']);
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

// Why (14 Nov and 21 Dec 2026, owner): readiness previously treated a factual certification as fillable. Both a factual certification and a legal acknowledgment belong with the applicant.
test('a factual attestation, an in-person question and a privacy acknowledgment stay with the person', async () => {
  const verdicts = judged({
    'I confirm I did not use AI to write this application': {reuse: 'consent', sensitive: false, person_only: true},
    'Can you attend an interview in our office on 3 Dec?': {reuse: 'one_job', sensitive: false, person_only: true},
    'I accept the privacy terms': {reuse: 'consent', sensitive: false, person_only: false},
    'Why this company?': {reuse: 'one_job', sensitive: false},
  });
  const asked = ['I confirm I did not use AI to write this application', 'Can you attend an interview in our office on 3 Dec?', 'I accept the privacy terms', 'Why this company?'];
  const formOnly = label => ({kind: 'answer', label, asked: label, formOnly: true});
  assert.deepEqual(consentMatch(missingOf(asked, verdicts, FACTS), {}).missing, asked.slice(0, 3).map(formOnly));
  // the real path: the AI's person_only flag survives classify and the kept verdict
  const client = {messages: {create: async () => ({content: [{type: 'text', text: JSON.stringify({verdicts: [
    {label: asked[0], verdict: 'consent', covered_by: '', value: '', topic: 'no ai', fact: '', asks: '', country: '', sensitive: false, person_only: true},
    {label: asked[2], verdict: 'consent', covered_by: '', value: '', topic: 'privacy', fact: '', asks: '', country: '', sensitive: false, person_only: false}]})}], usage: {}})}};
  const found = await matchReads(storage(), [{url: 'https://a.example/1', questions: [asked[0], asked[2]]}], {ai: {client}, facts: FACTS, answered: []});
  assert.deepEqual(consentMatch(found['https://a.example/1'], {}).missing, [asked[0], asked[2]].map(formOnly));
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

test('consent readiness follows the desktop fill preference in Background and Full automation', async () => {
  const checkbox = 'You may contact me to arrange an interview', menu = 'Contact about this application';
  const legal = 'I acknowledge the mandatory privacy policy', factual = 'I attest that my application is accurate', sensitive = 'May we share your health information?';
  const radio = 'Contact me about interview scheduling', labels = [checkbox, menu, legal, factual, sensitive, radio];
  const read = async questions => readFromLook({simple: true, ...await requiredQuestions(1, {
    sketch: async () => ({controls: [{type: 'select', label: menu, required: true}]}), labels: async () => {}, shown: async () => questions,
  })});
  const ordinary = [{label: checkbox, consentControl: true}, {label: menu, pick: true, consentControl: true}];
  const simple = await read(ordinary);
  const mixed = await read([...ordinary, {label: legal, consentControl: true}, {label: factual, consentControl: true}, {label: sensitive, consentControl: true}, {label: radio, pick: true}]);
  const kept = storage();
  const parts = {facts: [], answered: [], contactKeys: async () => ({}), ai: {client: {messages: {create: async () => ({content: [{type: 'text', text: JSON.stringify({verdicts: labels.map(label => ({
    label, verdict: 'consent', ordinary_consent: label !== legal, sensitive: label === sensitive, person_only: label === factual,
  }))})}]})}}}};
  for (const mode of ['fill', 'auto']) for (const acceptConsents of [true, false]) {
    kept.saveSettings({acceptConsents});
    const preference = await readFillSettings({storage: {get: async () => ({})}, ask: async (route, {body}) => {
      assert.equal(route, '/extension/fill-settings');
      return fillSettingsRoute(kept)(JSON.parse(body));
    }});
    assert.equal(mayAcceptConsents(withValues({mode}, preference), {acceptConsents}), acceptConsents);
    const matched = await matchReads(kept, [askedOf('simple', simple), askedOf('mixed', mixed)], parts);
    assert.equal(modeOfRead(consentRead({...simple, match: matched.simple}, {acceptConsents})).mode, acceptConsents ? 'auto' : 'fill', `${mode}, consent ${acceptConsents}`);
    assert.deepEqual(consentMatch(matched.mixed, {acceptConsents}).missing.map(item => item.label).sort(), [...(acceptConsents ? [] : [checkbox, menu]), legal, factual, sensitive, radio].sort());
    assert.ok(consentMatch(matched.mixed, {acceptConsents}).missing.every(item => item.formOnly));
  }
});

// Why (#5072, three review rounds on one cause): the check keeps facts only; this table is the one rule, with both settings against every control kind.
test('a stored consent is covered only by the current settings: both settings x tick box, choice, unknown, not ordinary', () => {
  const kinds = {tick: {ordinary: true, control: 'tick'}, choice: {ordinary: true, control: 'choice'}, unknown: {ordinary: true}, notOrdinary: {ordinary: false, control: 'tick'}};
  const covered = (kind, acceptConsents, clickDropdowns) => consentCovered({label: kind, ...kinds[kind]}, {acceptConsents, clickDropdowns});
  for (const acceptConsents of [true, false]) for (const clickDropdowns of [true, false]) {
    assert.equal(covered('tick', acceptConsents, clickDropdowns), acceptConsents, 'a tick box follows Consent boxes only');
    assert.equal(covered('choice', acceptConsents, clickDropdowns), acceptConsents && clickDropdowns, 'a choice needs both');
    assert.equal(covered('unknown', acceptConsents, clickDropdowns), false, 'an unknown control is the person\'s');
    assert.equal(covered('notOrdinary', acceptConsents, clickDropdowns), false, 'a consent that is not ordinary is the person\'s');
  }
  assert.equal(consentCovered({label: 'x', ordinary: true, control: 'choice'}, undefined), true, 'unsaved settings are the defaults: both on');
});

test('the match stores each consent as a fact and reads no setting; a consent a saved answer covers is settled as before', () => {
  const ordinary = {reuse: 'consent', ordinaryConsent: true, person_only: false, sensitive: false};
  const verdicts = judged({'Contact me': ordinary, 'Terms menu': ordinary, 'Other box': ordinary, 'Covered notice': {...ordinary, ordinaryConsent: false, covered_by: 'Saved notice'}, 'Saved box': {...ordinary, ordinaryConsent: false}});
  const found = missingOf(['Contact me', 'Terms menu', 'Other box', 'Covered notice', 'Saved box'], verdicts, [], () => '', new Set([keyOf('Saved box')]), [1], {consentControls: [0, 1]});
  assert.deepEqual(found, {missing: [], unjudged: 0, unnamed: 0, consents: [{label: 'Contact me', ordinary: true, control: 'tick'}, {label: 'Terms menu', ordinary: true, control: 'choice'}, {label: 'Other box', ordinary: true}]});
});

test('flipping each setting after the check changes the read without a new check', () => {
  const stored = {simple: true, eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: true, questions: ['Contact me', 'Terms menu'],
    match: {missing: [], unjudged: 0, unnamed: 0, consents: [{label: 'Contact me', ordinary: true, control: 'tick'}, {label: 'Terms menu', ordinary: true, control: 'choice'}]}};
  const pending = settings => consentRead(stored, settings).match.missing.map(item => item.label);
  assert.deepEqual(pending({}), []);
  assert.deepEqual(pending({clickDropdowns: false}), ['Terms menu'], 'drop-downs off after the check: the menu is the person\'s again');
  assert.deepEqual(pending({acceptConsents: false}), ['Contact me', 'Terms menu'], 'Consent boxes off after the check');
  assert.deepEqual(pending({acceptConsents: false, clickDropdowns: false}), ['Contact me', 'Terms menu']);
  assert.deepEqual(pending({}), [], 'turned back on: covered again, nothing was stored');
  assert.equal(modeOfRead(consentRead(stored, {clickDropdowns: false})).mode, 'fill');
  assert.equal(modeOfRead(consentRead(stored, {})).mode, 'auto');
});
