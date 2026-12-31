// A tailored CV that never reached its job is added when its files are opened, and never beside a document the job already has (GitHub #5508).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as cvlib from '../../../lib/cv.js';
import {addMissingCv} from '../../../lib/cv-catch-up.js';
import * as jobLetter from '../../../lib/job-letter.js';

const URL_ = 'https://jobs.example.test/role/1';

function rig(t, files = []) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-catch-up-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const storage = {settings: () => ({}), secret: () => '', path: (...parts) => path.join(dir, ...parts)};
  const attached = [], held = [...files];
  const call = async (_, entity, method, kwargs) => {
    if (method === 'files') return held;
    if (method === 'get') return {id: 'app-1'};
    attached.push(kwargs);
    held.push({name: kwargs.name, content_type: 'application/pdf', size: 1, data: 'AA=='});
    return null;
  };
  const tailored = (code, {url = URL_, createdAt = '2026-12-31T08:00:00.000Z', title = 'Dev | Remote'} = {}) =>
    cvlib.save(storage, code, {job: {code, url, title, company: 'Acme'}, createdAt, cv: {}}, Buffer.from('%PDF'));
  const seen = () => held.map(file => ({name: file.name, type: file.content_type}));
  const add = () => addMissingCv(storage, 'app-1', URL_, seen(), {call});
  return {storage, attached, tailored, add};
}
const file = (name, type = 'application/octet-stream') => ({name, content_type: type, size: 1, data: 'AA=='});

test('the CV made for exactly this address is added, under its job name', async t => {
  const r = rig(t, [file('reply.png', 'image/png')]);
  r.tailored('J1');
  assert.equal(await r.add(), true);
  assert.deepEqual(r.attached.map(one => [one.app_id, one.name, one.path]), [['app-1', 'CV · Acme · Dev | Remote.pdf', cvlib.pdfPath(r.storage, 'J1')]]);
});

test('the same title and company at another address is another job: nothing added', async t => {
  const r = rig(t);
  r.tailored('J1', {url: `${URL_}0`});
  assert.equal(await r.add(), false);
  assert.equal(r.attached.length, 0);
});

test('two CVs for one address: the clearly newest goes; with no newest, neither', async t => {
  const newest = rig(t);
  newest.tailored('J1', {createdAt: '2026-12-30T08:00:00.000Z'});
  newest.tailored('J2', {createdAt: '2026-12-31T08:00:00.000Z'});
  await newest.add();
  assert.deepEqual(newest.attached.map(one => one.path), [cvlib.pdfPath(newest.storage, 'J2')]);
  for (const createdAt of ['2026-12-31T08:00:00.000Z', '']) {
    const tie = rig(t);
    tie.tailored('J1', {createdAt: '2026-12-31T08:00:00.000Z'});
    tie.tailored('J2', {createdAt});
    assert.equal(await tie.add(), false, `no clear newest (${createdAt || 'no date'})`);
    assert.equal(tie.attached.length, 0);
  }
});

test('any PDF or Word file the person has there, under any name, means nothing is added', async t => {
  for (const own of [file('resume final.pdf'), file('Ada.DOCX'), file('scan', 'application/pdf'), file('me.doc'), file('Letter_Somebody_Else.pdf')]) {
    const r = rig(t, [own]);
    r.tailored('J1');
    assert.equal(await r.add(), false, own.name);
    assert.equal(r.attached.length, 0);
  }
});

test('the job\'s own cover letter is not a CV: the CV is added beside it', async t => {
  const dir = rig(t);   // the letter's name comes from its record
  dir.tailored('J1');
  jobLetter.save(dir.storage, 'J1', {job: {code: 'J1', company: 'Acme', title: 'Dev', url: URL_}, text: 'x'}, Buffer.from('%PDF'));
  const name = jobLetter.finalName(dir.storage, jobLetter.load(dir.storage, 'J1'));
  const calls = [];
  const added = await addMissingCv(dir.storage, 'app-1', URL_, [{name, type: 'application/pdf'}], {call: async (_, e, method, kwargs) => {
    if (method === 'files') return [file(name, 'application/pdf')];
    if (method === 'get') return {id: 'app-1'};
    calls.push(kwargs.name); return null;
  }});
  assert.deepEqual([added, calls.length], [true, 1]);
});

test('two readers of one job at once add it once', async t => {
  const r = rig(t);
  r.tailored('J1');
  assert.deepEqual(await Promise.all([r.add(), r.add()]), [true, true]);
  assert.equal(r.attached.length, 1);
});

test('a CV removed from the job stays removed: added once, or seen there once, is enough', async t => {
  const added = rig(t);
  added.tailored('J1');
  await added.add();
  assert.equal(await addMissingCv(added.storage, 'app-1', URL_, [], {call: async () => assert.fail('nothing is read or written')}), false);
  const seen = rig(t, [file('CV · Acme · Dev - Remote.pdf', 'application/pdf')]);
  seen.tailored('J1');
  await seen.add();
  assert.equal(await addMissingCv(seen.storage, 'app-1', URL_, [], {call: async () => assert.fail('nothing is read or written')}), false);
  assert.equal(seen.attached.length, 0);
});

test('the person\'s own file does not count: once it is removed, the job gets its tailored CV', async t => {
  const own = rig(t, [file('My resume.pdf', 'application/pdf')]);
  own.tailored('J1');
  await own.add();
  await addMissingCv(own.storage, 'app-1', URL_, [], {call: async (_, entity, method, kwargs) => {
    if (method === 'files') return [];
    if (method === 'get') return {id: 'app-1'};
    own.attached.push(kwargs);
    return null;
  }});
  assert.equal(own.attached.length, 1);
});
