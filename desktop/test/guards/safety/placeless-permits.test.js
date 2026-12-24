// Guard: safety — an answer to a work-permit question that names no place, given for one job, never decides another job's form or its score; the saved line itself is never touched.
// Why (A86, 21 Dec 2026, met live on 0.9.82): "… authorized to work in the location of the role?: No", saved from a form for a job in London, answered a job in Berlin "No". Made-up person.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as learned from '../../../lib/learned.js';
import * as waiting from '../../../lib/waiting-answers.js';
import {answeredHere, isPermit, isPlaceless, withoutPlaceless} from '../../../lib/placeless-permits.js';
import * as sections from '../../../lib/profile-sections.js';
import {localEnv} from '../../../lib/server-env.js';
import {createStorage} from '../../../lib/storage.js';
import {FILE, writeRights} from '../../../lib/work-rights.js';
import {keyOf} from '../../../renderer/question-filter.js';

const HERE = 'Are you legally authorized to work in the location of the role?', NEED = 'Will you now or in the future require sponsorship for employment visa status within the location of the role?';
const UK = 'Do you require sponsorship to work in the UK?';
const judged = (asks, from = '') => ({reuse: 'details', fact: from ? 'United Kingdom' : 'Nationality', asks, from, covered_by: '', proposal: '', row: '', v: 8});
const LINES = [{label: 'EU / EEA + Switzerland', value: 'yes, freely', kind: 'per_country'}, {label: 'United Kingdom', value: 'no, needs sponsorship', kind: 'per_country'},
  {label: HERE, value: 'No'}, {label: NEED, value: 'Yes'}, {label: UK, value: 'Yes'}];
function person() {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-placeless-')), {encrypt: v => v, decrypt: v => v});
  storage.saveSettings({store: 'sqlite', telemetry: false, profileMovedAt: '2026-10-01T00:00:00Z', workRightsMovedAt: '2026-10-01T00:00:00Z',
    questionVerdicts: {[keyOf(HERE)]: judged('work_right'), [keyOf(NEED)]: judged('sponsorship'), [keyOf(UK)]: judged('sponsorship', 'no, needs sponsorship')}});
  return storage;
}

test('the fill reads the zones and the lines that name a country, never the ones that name no place; the Profile keeps them all', async () => {
  const storage = person();
  await sections.save(storage, 'eligibility', LINES);
  const read = await localEnv(storage).PROFILE_TEXT;
  assert.ok(!read.includes('location of the role'), read);
  for (const kept of ['EU / EEA + Switzerland', 'United Kingdom', UK]) assert.ok(read.includes(kept), kept);
  assert.deepEqual((await sections.read(storage)).eligibility.map(line => line.label), LINES.map(line => line.label), 'nothing was deleted');
});

test('the engine scores jobs by the zones, not by an answer given for one job', () => {
  const storage = person();
  writeRights(storage, LINES);
  assert.deepEqual(JSON.parse(storage.readText(FILE)).unread, [`${UK}: Yes`]);
});

test('a line is found however the page writes it, and only by its whole question', () => {
  const storage = person(), page = [`- ${HERE}: No`, `* **${HERE}** : No`, `| ${HERE} | No |`, `- ${HERE.replace('?', '')} in the UK?: No`, '- Notice period: 3 months'];
  assert.deepEqual(withoutPlaceless(storage, page.join('\n')).split('\n'), page.slice(3));
  assert.equal(isPlaceless(storage, UK), false);
  assert.equal(isPlaceless({settings: () => ({})}, HERE), false, 'never judged: nothing is hidden');
});

test('an answer typed on a form to such a question is not kept for other jobs, even when the panel said Remember', async () => {
  const storage = person(), client = {messages: {create: async () => { throw new Error('busy'); }}};
  assert.deepEqual(await learned.rememberDefaults(storage, [HERE, 'Notice period'], {client}), {[HERE]: false, 'Notice period': true});
  const saved = await learned.save(storage, {items: [{label: HERE, value: 'No'}, {label: 'Preferred editor', value: 'Vim'}]}, {client});
  assert.deepEqual(saved, {ok: true, count: 0}, 'the AI is busy: the other answer waits');
  const all = `${JSON.stringify(waiting.list(storage))}\n${await localEnv(storage).ANSWERS_TEXT}\n${JSON.stringify((await sections.read(storage)).eligibility || [])}`;
  assert.ok(all.includes('Vim') && !all.includes('location of the role'), all);
});

test('an answer given in the app to such a question never falls back to a fact for every job, with or without a form that can keep it (Claude review on #5089)', () => {
  const storage = person(), asked = [], forms = keeps => ({answerMine: (...given) => { asked.push(given); return keeps; }});
  assert.deepEqual(answeredHere(storage, forms(true), HERE, 'No', 's1'), {ok: true, kept: true});
  assert.deepEqual(answeredHere(storage, forms(false), HERE, 'No', 's1'), {ok: true, kept: false}, 'the form is filled again and asks there');
  assert.equal(answeredHere(storage, forms(true), HERE, 'No').ok, false, 'no form: refused in words, not saved');
  assert.deepEqual(asked, [['s1', HERE, 'No'], ['s1', HERE, 'No']]);
  assert.equal(answeredHere(storage, forms(true), 'What is your notice period?', '1 month', 's1'), null, 'any other question is saved as before');
});

test('A334: a long permit question judged under its first 120 characters is still one when it is asked whole, and its saved line is read for no job', () => {
  const whole = 'Are you legally authorized to work, for any employer and without any restriction on hours or on duration, in the location of the role you apply for?', cut = whole.slice(0, 120);
  const storage = {settings: () => ({questionVerdicts: {[keyOf(cut)]: {asks: 'work_right', reuse: 'details', from: ''}}})};
  assert.deepEqual([isPlaceless(storage, whole), isPermit(storage, whole)], [true, true]);
  assert.equal(withoutPlaceless(storage, `- ${whole}: No\n- Notice period: 1 month`), '- Notice period: 1 month');
  assert.equal(isPermit(storage, 'Notice period'), false);
});
