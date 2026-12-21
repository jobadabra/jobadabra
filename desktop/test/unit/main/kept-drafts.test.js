// A112 (the owner's rule: nothing the person did is lost): what they pick or type in the drawer is on disk with its session at once. Made-up labels, a temp folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {draftKeeping} from '../../../lib/draft-keeping.js';
import {createKeptForms} from '../../../lib/kept-forms.js';

const folder = t => { const at = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-drafts-')); t.after(() => fs.rmSync(at, {recursive: true, force: true})); return at; };

test('a draft is read back by a new start of the app, and a cleared answer stays cleared', t => {
  const at = folder(t), first = createKeptForms(at);
  first.drafts.put('s1', 'Do you need a visa?', 'No');
  first.drafts.put('s1', 'City', '');
  assert.deepEqual(createKeptForms(at).drafts.of('s1'), {'Do you need a visa?': 'No', City: ''});
  assert.equal(createKeptForms(at).read('s1'), null, 'a draft is no kept copy of the form');
});

test('a draft taken back is gone', t => {
  const kept = createKeptForms(folder(t));
  kept.drafts.put('s1', 'City', 'Berlin');
  kept.drafts.put('s1', 'City', null);
  assert.deepEqual(kept.drafts.of('s1'), {});
});

test('drafts go with their application, stay while the job may start again, and go after 30 days', t => {
  let time = 1_000_000;
  const kept = createKeptForms(folder(t), {now: () => time});
  kept.drafts.put('s1', 'City', 'Berlin');
  kept.forget('s1', {keepFiles: true});
  assert.deepEqual(kept.drafts.of('s1'), {City: 'Berlin'});
  kept.forget('s1');
  assert.deepEqual(kept.drafts.of('s1'), {});
  kept.drafts.put('s2', 'City', 'Berlin');
  time += 31 * 24 * 60 * 60 * 1000;
  kept.sweep();
  assert.deepEqual(kept.drafts.of('s2'), {});
});

test('a session name that is a path writes nothing', t => {
  const at = folder(t), kept = createKeptForms(at);
  assert.equal(kept.drafts.put('../x', 'City', 'Berlin'), false);
  assert.deepEqual(fs.readdirSync(at), []);
});

test('one log line for each field kept, cleared or refused, with the field\'s id and no answer', t => {
  const lines = [], kept = createKeptForms(folder(t)), drafts = draftKeeping(() => kept.drafts, (_, message, fields) => lines.push([message, fields]));
  for (const value of ['B', 'Be', 'Berlin']) drafts.put('s1', 'City', value, 'kept');
  drafts.put('s1', 'City', '', 'kept');
  drafts.put('s1', 'Visa', null, 'refused', [{label: 'Visa', key: 'r-1'}]);
  assert.deepEqual(lines.map(([, fields]) => [fields.field === 'r-1' ? 'r-1' : 'hash', fields.outcome]), [['hash', 'kept'], ['hash', 'cleared'], ['r-1', 'refused']]);
  assert.doesNotMatch(JSON.stringify(lines), /Berlin|City|Visa/);
});

test('a draft that cannot be written is said so', () => {
  const lines = [], drafts = draftKeeping(() => ({put: () => { throw Object.assign(new Error('full'), {code: 'ENOSPC'}); }}), (_, message, fields) => lines.push([message, fields.code]));
  assert.deepEqual(drafts.put('s1', 'City', 'Berlin', 'kept'), {ok: false});
  assert.deepEqual(lines, [['drawer pick not kept', 'ENOSPC']]);
});
