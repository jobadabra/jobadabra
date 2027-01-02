// Work eligibility journey (#2322), registered by journeys.test.js so the shared scenario file stays within its size limit: a form's right-to-work and
// sponsorship questions are answered from Nationality and the zones, never asked of the person. Fictional applicant.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createStorage} from '../lib/storage.js';
import {answerContext} from '../shared/app-core/extension.js';

// Owner, 28 Oct 2026: "ask as less as possible the user and … conclude as much as possible, by ourselves".
test('scenario: a Romanian national is never asked "authorised to work in Germany?" or "sponsorship for Berlin?"; the US one stays asked', async () => {
  const {openStore} = await import('../lib/store/index.js');
  const {factsOf} = await import('../lib/base-facts.js');
  const {ensure} = await import('../lib/question-verdicts.js');
  const {visibleQuestions} = await import('../renderer/question-filter.js');
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-eligibility-journey-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  await openStore(storage).page('profile').write('## 🛂 Work eligibility\n- Nationality: Romania\n- United States: ❓ yes, freely / yes, with a permit / no, needs sponsorship [per country]\n');
  const asked = {'Are you legally authorised to work in Germany?': ['work_right', 'DE'], 'Will you require visa sponsorship to work in Berlin?': ['sponsorship', 'DE'],
    'Are you authorised to work in the United States?': ['work_right', 'US']};
  const client = {messages: {create: async () => ({content: [{type: 'text', text: JSON.stringify({verdicts: Object.entries(asked).map(([label, [asks, country]]) => (
    {label, verdict: 'reusable', covered_by: '', value: '', topic: '', fact: '', asks, country}))})}]})}};
  const rows = Object.keys(asked).map(question => ({question}));
  const facts = await factsOf(storage);   // the form path: lib/question-lists.js judges, then the shared filter shows
  const {verdicts} = await ensure(storage, rows.map(row => row.question), {facts, ai: {client}});
  const {shown} = visibleQuestions(rows, verdicts, {open: facts.filter(fact => !fact.value).map(fact => fact.label)});
  assert.deepEqual(shown.map(row => row.question), ['Are you authorised to work in the United States?'], 'the EU questions are answered from the zone your nationality opens');
  const kept = Object.values(storage.settings().questionVerdicts);
  assert.deepEqual(kept.filter(entry => entry.reuse === 'details').map(entry => [entry.fact, entry.proposal]).sort(), [['EU / EEA + Switzerland', 'No'], ['EU / EEA + Switzerland', 'Yes']]);
});

// Why (A86, 21 Dec 2026, met live on 0.9.82): "No" to a question that says only "the location of the role", given for a job in London, answered a job in Berlin.
test('scenario: "not authorised in the location of the role", given on a London form, is not read for a job in Berlin; it stays with the London form and in the Profile', async () => {
  const {openStore} = await import('../lib/store/index.js');
  const {factsOf} = await import('../lib/base-facts.js');
  const {ensure} = await import('../lib/question-verdicts.js');
  const {keptFormsFor} = await import('../lib/kept-forms.js');
  const {localEnv} = await import('../lib/server-env.js');
  const HERE = 'Are you legally authorized to work in the location of the role?', LONDON = 'https://jobs.example.test/london', BERLIN = 'https://jobs.example.test/berlin';
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-placeless-journey-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  const page = openStore(storage).page('profile');
  await page.write(`## 🛂 Work eligibility\n- EU / EEA + Switzerland: yes, freely [per country]\n- United Kingdom: no, needs sponsorship [per country]\n- ${HERE}: No\n`);
  const reads = async url => (await answerContext(localEnv(storage), url)).profile;
  assert.ok((await reads(BERLIN)).includes(HERE), 'positive control: read before the question is judged');
  const client = {messages: {create: async () => ({content: [{type: 'text', text: JSON.stringify({verdicts: [{label: HERE, verdict: 'reusable', covered_by: '', value: '', topic: 'work authorization', fact: '', asks: 'work_right', country: ''}]})}]})}};
  await ensure(storage, [HERE], {facts: await factsOf(storage), ai: {client}});
  const berlin = await reads(BERLIN);
  assert.ok(!berlin.includes('location of the role') && berlin.includes('EU / EEA + Switzerland') && berlin.includes('United Kingdom'), berlin);
  assert.ok((await page.text()).includes(HERE), 'the saved line is still in the Profile');
  const forms = keptFormsFor(storage), at = `${LONDON}#jobpilotto-fill=s1`;
  forms.save('s1', LONDON, {url: at, snapshot: {fields: [{id: 'first', name: 'first', type: 'text', label: 'First name', value: 'Ada'}], files: []}, storage: {cookies: []}});
  forms.noteAsked(at, {asked: [{field: 'q', label: HERE, answer: null}], facts: []}, LONDON);
  const {registerApplyHandlers} = await import('../lib/apply-handlers.js'), handles = new Map();
  registerApplyHandlers({DEMO: false, extensionGate: () => null, allowanceBlock: () => null, needsNotion: () => null, claudeConsent: async () => true, staleNote: () => '', background: {handle: () => ({}), cannotRead: () => '', canRead: () => true}, applyRunner: {},
    ipcMain: {handle: (name, fn) => handles.set(name, fn)}, storage, terminals: {}, pipeline: {}, getWindow: () => null});
  const remember = (...given) => handles.get('rememberAnswer')({}, ...given), before = await page.text();
  assert.deepEqual(await remember(HERE, 'No', 's1'), {ok: true, kept: true}, 'answered in the app, for that form');
  assert.equal((await remember(HERE, 'No', 'gone')).ok, true, 'its copy is gone: the form asks again');
  assert.equal((await remember(HERE, 'No')).ok, false, 'no form: refused in words');
  assert.equal(await page.text(), before, 'none of them reached the Profile');
  assert.deepEqual([forms.theirsFor(LONDON).values.find(each => each.label === HERE).value, forms.theirsFor(BERLIN)], ['No', null]);
});

test('scenario: a form asks about Canada, the table has no word on it: asked once in Fill your details, and the next form is answered from that row', async () => {
  const {answerForm} = await import('../shared/app-core/extension.js');
  const sections = await import('../lib/profile-sections.js'), {workTable, askCountries} = await import('../lib/base-facts.js'), review = await import('../lib/details-review.js');
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-canada-journey-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  await sections.save(storage, 'eligibility', [{label: 'Nationality', value: 'Romania'}]);
  const field = {field: 'q', label: 'May you work in Canada without sponsorship?', type: 'radio', options: ['Yes', 'No'], required: true};
  const reply = {stop_reason: 'end_turn', usage: {billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify({eligible: true, eligibility_note: '', pay_asks: [], start_asks: [],
    permit_asks: [{field: 'q', asks: 'work_right', countries: ['CA'], searched: false, yes: 'Yes', no: 'No'}], answers: [{field: 'q', note: '', value: 'Yes', confidence: 'high', category: 'knockout', use: 'fill', fact: 'work_permit', link_box: 'none', declares: 'none', source: ''}]})}]};
  const fill = async () => (await answerForm({PROFILE_TEXT: '', ANSWERS_TEXT: '', CV_FACTS_TEXT: '', WORK_TABLE: await workTable(storage), onUnknownCountries: codes => askCountries(storage, codes),
    store: {findJob: async () => null, kit: async () => null}}, {url: 'https://forms.example.test/a', fields: [field]}, {messages: {create: async () => reply}})).answers[0];
  assert.deepEqual([(await fill()).value, (await fill()).use], ['', 'kind'], 'asked of the person, never typed');
  const asked = (await review.pending(storage)).filter(item => item.question === 'May you work in Canada?');
  assert.equal(asked.length, 1, 'one question, however many forms');
  assert.equal((await review.answer(storage, asked[0].key, 'no, needs sponsorship')).ok, true);
  const answered = await fill();
  assert.deepEqual([answered.value, answered.use], ['No', 'fill']);
});

test('scenario: the form check of a Berlin job and a London job reads "authorised to work in the location of the role?" from the table, not from an old saved line', async () => {
  const sections = await import('../lib/profile-sections.js'), {matchReads} = await import('../lib/triage-match.js');
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-check-journey-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  await sections.save(storage, 'eligibility', [{label: 'Nationality', value: 'Romania'}]);
  storage.writeText('data/geo.json', JSON.stringify({berlin: {kind: 'city', cc: 'DE'}, london: {kind: 'city', cc: 'GB'}}));
  const question = 'Are you authorised to work in the location of the role?';
  const verdict = {label: question, verdict: 'reusable', covered_by: '', value: '', topic: 'right to work', fact: '', asks: 'work_right', country: '', sensitive: false, person_only: false, market_pay: false};
  const client = {messages: {create: async () => ({stop_reason: 'end_turn', usage: {}, content: [{type: 'text', text: JSON.stringify({verdicts: [verdict]})}]})}};
  const reads = [{url: 'https://jobs.example/berlin', questions: [question]}, {url: 'https://jobs.example/london', questions: [question]}];
  const found = await matchReads(storage, reads, {ai: {client}, contactKeys: async () => ({}), locationOf: async url => (url.endsWith('berlin') ? 'Berlin' : 'London')});
  assert.deepEqual(found[reads[0].url].missing, [], 'a Romanian may work in Germany');
  assert.deepEqual(found[reads[1].url].missing.map(item => item.label), ['United Kingdom'], 'the zone with no row is what the person must fill');
});

test('scenario: a shared list says "Exercise Submission (Shared URL)" is your website: it neither fills the page nor counts as covered in the form check', async () => {
  const {keysFor} = await import('../lib/contact-keys.js'), {forExtension} = await import('../lib/aliases.js');
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-sample-journey-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  const box = 'exercise submission (shared url)', shared = [{key: 'website', phrase: box}];
  storage.writeText('contact-label-keys.json', JSON.stringify({[box]: 'website'}));
  storage.writeText('aliases-cache.json', JSON.stringify({at: Date.now(), aliases: shared}));   // clock: relative (a shared pack read just now)
  const client = {messages: {create: async () => ({stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({items: [{label: box, key: 'none'}]})}]})}};
  assert.deepEqual(await keysFor(storage, [box], {client, aliases: shared}), {[box]: ''});
  assert.deepEqual(await forExtension(storage, {fetcher: async () => { throw new Error('offline'); }}), []);
});

// Why (2 Jan 2027, the first account moved from Notion): the move stores "[per country]" as "\[per country\]"; read raw, every row of the table was lost, so a form asked again or an EU nationality answered over a stricter row.
test('scenario: the data was moved from Notion: a form is still answered from the saved rows, a stricter row before the nationality, and nothing is asked again', async () => {
  const {answerForm} = await import('../shared/app-core/extension.js'), {openStore} = await import('../lib/store/index.js'), {workTable, askCountries} = await import('../lib/base-facts.js');
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-moved-journey-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  await openStore(storage).page('profile').write(['## 🛂 Work eligibility', '', '- Nationality: Norway \\[per country\\]', '- EU / EEA + Switzerland: no, needs sponsorship \\[per country\\]', '- Canada: no, needs sponsorship \\[per country\\]', ''].join('\n'));
  const asked = [], fill = async (country, code) => {
    const field = {field: 'q', label: `May you work in ${country} without sponsorship?`, type: 'radio', options: ['Yes', 'No'], required: true};
    const reply = {stop_reason: 'end_turn', usage: {billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify({eligible: true, eligibility_note: '', pay_asks: [], start_asks: [],
      permit_asks: [{field: 'q', asks: 'work_right', countries: [code], searched: false, yes: 'Yes', no: 'No'}], answers: [{field: 'q', note: '', value: 'Yes', confidence: 'high', category: 'knockout', use: 'fill', fact: 'work_permit', link_box: 'none', declares: 'none', source: ''}]})}]};
    const {answers: [answer]} = await answerForm({PROFILE_TEXT: '', ANSWERS_TEXT: '', CV_FACTS_TEXT: '', WORK_TABLE: await workTable(storage), onUnknownCountries: codes => { asked.push(...codes); return askCountries(storage, codes); },
      store: {findJob: async () => null, kit: async () => null}}, {url: 'https://forms.example.test/a', fields: [field]}, {messages: {create: async () => reply}});
    return [answer.value, answer.use];
  };
  assert.deepEqual([await fill('Canada', 'CA'), await fill('Germany', 'DE')], [['No', 'fill'], ['No', 'fill']], 'the saved rows answer, not the AI\'s "Yes"');
  assert.deepEqual(asked, []);
});
