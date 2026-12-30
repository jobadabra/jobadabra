// lib/prepare-cv.js and lib/prepare-letter.js under plain Node: a tailored CV and a cover letter made with a stand-in AI and printer, with no job store and no window.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {tailoredCv} from '../../../lib/prepare-cv.js';
import {letterPdf, letterRecord} from '../../../lib/prepare-letter.js';

const base = {name: 'Ada Example', title: 'Engineer', summary: 'Builds things.', skills: [{group: 'Code', items: ['Go', 'SQL']}],
  jobs: [{company: 'Northwind', roles: [{title: 'Engineer', dates: '2020 - 2024', bullets: ['Built the billing service', 'Ran the on-call rota']}]}],
  education: [], languages: [], extras: []};
const job = {title: 'Backend Engineer', company: 'Contoso', url: 'https://jobs.example/1', description: 'Go and SQL.', location: 'Remote'};
const usage = {input_tokens: 10, output_tokens: 10};
const answering = value => ({engine: 'api', messages: {create: async () => ({content: [{type: 'text', text: JSON.stringify(value)}], usage, stop_reason: 'end_turn'})}});
const about = {parts: {}, lacked: []};

function stand(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prepare-documents-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return {settings: () => ({}), secret: () => '', path: (...parts) => path.join(dir, ...parts)};
}

test('a tailored CV is made from what it is given: the record and the PDF, nothing saved', async t => {
  const storage = stand(t), printed = [], steps = [];
  const change = {title: 'Backend Engineer', summary: base.summary, skills: base.skills, jobs: [{company: 'Northwind', roles: [{bullets: [{source: 0, text: 'Built the billing service'}, {source: 1, text: 'Ran the on-call rota'}]}]}], changes: ['New title']};
  const made = await tailoredCv(storage, {code: 'J1', job, base, known: 'Go SQL', about, key: '', client: answering(change), spent: 0.02,
    draw: {printPdf: async page => { printed.push(fs.readFileSync(page, 'utf8')); return {pdf: Buffer.from('%PDF stand-in'), overflow: []}; }},
    flow: {step: step => steps.push(step)}});
  assert.equal(made.pdf.toString(), '%PDF stand-in');
  assert.deepEqual(made.record.job, {code: 'J1', title: job.title, company: job.company, url: job.url});
  assert.deepEqual(made.record.changes, ['New title']);
  assert.equal(made.record.template, 'no-reader');
  assert.ok(made.cost >= 0.02, 'what was already spent is counted');
  assert.equal(printed.length, 1);
  assert.match(printed[0], /Ada Example/);
  assert.deepEqual(steps, ['write', 'check', 'print']);
  assert.equal(fs.existsSync(storage.path('cv/jobs/J1.json')), false, 'the caller keeps it');
});

test('a cover letter is written and drawn from what it is given', async t => {
  const storage = stand(t);
  const record = await letterRecord(storage, {job: {...job, code: 'J1'}, cv: base, kitLetter: 'Dear team, I built the billing service.', about, name: 'Ada Example', client: answering({})});
  assert.equal(record.source, 'kit');
  assert.match(record.text, /billing service/);
  let page = '';
  const pdf = await letterPdf(storage, {code: 'J1', text: record.text, contact: {}, printPdf: async file => { page = fs.readFileSync(file, 'utf8'); return {pdf: Buffer.from('letter')}; }});
  assert.equal(pdf.toString(), 'letter');
  assert.match(page, /billing service/);
});
