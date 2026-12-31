// lib/prepare-inputs.js: what our servers get to prepare an application. A CV and a letter made in an empty folder from those inputs alone equal the ones made on the computer that built them.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as cvlib from '../../../lib/cv.js';
import {keyOf} from '../../../renderer/question-filter.js';
import {tailoredCv} from '../../../lib/prepare-cv.js';
import {prepareInputs} from '../../../lib/prepare-inputs.js';
import {letterPdf, letterRecord, signerName} from '../../../lib/prepare-letter.js';
import {createStorage} from '../../../lib/storage.js';
import * as store from '../../../lib/store/index.js';
import {tailorFacts} from '../../../lib/tailor-facts.js';

const main = {name: 'Ada Example', title: 'Engineer', summary: 'Builds things.', skills: 'Go, SQL',
  jobs: [{company: 'Northwind', roles: [{title: 'Engineer', period: '2020 - 2024', bullets: ['Built the billing service', 'Ran the on-call rota']}]}], education: []};
const job = {code: 'J1', title: 'Backend Engineer', company: 'Contoso', url: 'https://jobs.example/1', description: 'Go and SQL.', location: 'Remote'};
const change = {summary: main.summary, skills: main.skills, jobs: [{company: 'Northwind', roles: [{title: 'Engineer', skills: '', bullets: [{source: 1, text: 'Ran the on-call rota'}, {source: 0, text: 'Built the billing service'}]}]}], changes: []};
const letter = {letter: 'Dear team, I built the billing service at Northwind.'};

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prepare-inputs-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const storage = createStorage(dir, {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  return storage;
}
/** The person's CV files: what the store holds for no job (`documents`), so both sides have them. */
function addCv(storage) {
  const pdf = Buffer.from('%PDF made-up');
  fs.mkdirSync(storage.path('cv'), {recursive: true});
  fs.writeFileSync(storage.path('cv.pdf'), pdf);
  fs.writeFileSync(storage.path('cv/cv.json'), JSON.stringify(main));
  fs.writeFileSync(storage.path('cv/import.json'), JSON.stringify({pdf: crypto.createHash('sha256').update(pdf).digest('hex').slice(0, 16)}));
}
/** A stand-in AI that keeps every request it is sent. */
const recording = (answer, sent) => ({engine: 'api', messages: {create: async request => {
  sent.push(request);
  return {content: [{type: 'text', text: JSON.stringify(answer)}], usage: {input_tokens: 10, output_tokens: 10}, stop_reason: 'end_turn'};
}}});
/** Each side has its own temp folder, so its name is taken out of the pages before they are compared. */
async function documents(storage, {base, known, about, letterAbout, contact}) {
  const sent = [], pages = [];
  const printPdf = async file => { pages.push(fs.readFileSync(file, 'utf8').replaceAll(path.basename(path.dirname(storage.path('cv'))), 'FOLDER')); return {pdf: Buffer.from('%PDF'), overflow: []}; };
  const cv = await tailoredCv(storage, {code: job.code, job, base, known, about, key: '', client: recording(change, sent), draw: {printPdf}, flow: {step: () => {}}});
  const written = await letterRecord(storage, {job, cv: cv.record.cv, about: letterAbout, name: signerName(contact), client: recording(letter, sent)});
  await letterPdf(storage, {code: job.code, text: written.text, contact, printPdf});
  return {sent, pages, cv: {...cv.record, createdAt: ''}, letter: {...written, createdAt: ''}};
}

test('documents made from the inputs alone equal the computer’s own', async t => {
  const mac = folder(t);
  addCv(mac);
  await store.openStore(mac).page('profile').write('## 📇 Contact details\n- First name: Ada\n- Last name: Example\n- Email: ada@example.com\n\n## Target roles\n- Backend engineer\n');
  await store.openStore(mac).page('answers').write('## Common questions\n- Notice period: 3 months\n');
  mac.writeText('config/search.json', JSON.stringify({target_roles: ['backend engineer']}));

  const inputs = JSON.parse(JSON.stringify(await prepareInputs(mac, {now: new Date('2026-01-02T03:04:05Z')})));
  assert.equal(inputs.madeAt, '2026-01-02T03:04:05.000Z');
  assert.equal(inputs.cvHash, cvlib.pdfHash(mac));
  assert.deepEqual(inputs.cv, main);
  assert.equal(inputs.contact.email, 'ada@example.com');
  assert.match(inputs.search, /backend engineer/);
  assert.deepEqual([inputs.acceptConsents, inputs.clickDropdowns, inputs.allowIneligible], [true, true, false]);

  const server = folder(t);   // no Profile, no answers, no settings of theirs: the files and the inputs are all it has
  addCv(server);
  const facts = await tailorFacts(mac, cvlib.baseCv(mac));
  const own = await documents(mac, {...facts, letterAbout: null, contact: inputs.contact});   // the letter reads About you itself, as the Mac does
  const there = await documents(server, {base: inputs.cvBase, known: inputs.known, about: inputs.about.cv_tailor, letterAbout: inputs.about.letter, contact: inputs.contact});
  assert.equal(own.sent.length, 2);
  assert.deepEqual(there.sent, own.sent, 'each request sent to the AI');
  assert.deepEqual(there.cv, own.cv);
  assert.deepEqual(there.letter, own.letter);
  assert.deepEqual(there.pages, own.pages);
});

test('no API key is in the inputs, only which AI the person uses', async t => {
  const storage = folder(t);
  addCv(storage);
  storage.setSecret('ANTHROPIC_API_KEY', 'sk-ant-made-up-key');
  const inputs = await prepareInputs(storage);
  assert.equal(inputs.ai.kind, 'api');
  assert.doesNotMatch(JSON.stringify(inputs), /sk-ant/);
});

test('nothing is built without a CV, or from a CV read from another PDF', async t => {
  const storage = folder(t);
  assert.equal(await prepareInputs(storage), null);
  addCv(storage);
  fs.writeFileSync(storage.path('cv.pdf'), '%PDF a newer one');
  assert.equal(await prepareInputs(storage), null);
});

// Sensitive answers (health, disability, ethnicity, religion, sexual orientation, criminal record) need the person's own separate yes: they are not part of these inputs.
test('an answer judged sensitive, or not judged yet, is nowhere in the inputs', async t => {
  const storage = folder(t);
  addCv(storage);
  await store.openStore(storage).page('answers').write('## Learned from forms\n| Question | Answer |\n|---|---|\n| Notice period | three-months-marker |\n| Do you have a disability | disability-marker |\n| What is your religion | unjudged-marker |\n');
  storage.saveSettings({questionVerdicts: {[keyOf('Notice period')]: {sensitive: false, sensitiveRule: 2}, [keyOf('Do you have a disability')]: {sensitive: true}},
    questionFormats: {[keyOf('Notice period')]: {kind: 'text'}, [keyOf('Do you have a disability')]: {kind: 'text'}, [keyOf('What is your religion')]: {kind: 'text'}}});   // a kind, so only the sensitive verdict can keep one out
  const all = JSON.stringify(await prepareInputs(storage));
  assert.match(all, /three-months-marker/, 'an ordinary answer is there, so the answers were read');
  assert.doesNotMatch(all, /disability-marker|unjudged-marker/);
});
