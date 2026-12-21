// The form check answers a right-to-work question from the person's table, for the question's country or the job's own as the search placed it; what it cannot tell stays as before.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as sections from '../../../lib/profile-sections.js';
import {createStorage} from '../../../lib/storage.js';
import {askCountries} from '../../../lib/base-facts.js';
import {ensure} from '../../../lib/question-verdicts.js';
import {permitCheck} from '../../../lib/work-check.js';
import {missingOf} from '../../../lib/triage-match.js';
import {keyOf} from '../../../renderer/question-filter.js';

const fresh = () => { const s = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-work-check-')), {encrypt: v => v, decrypt: v => v}); s.saveSettings({store: 'sqlite', telemetry: false}); return s; };
const table = {nationality: ['RO'], rows: [{codes: ['DE', 'RO'], status: 'yes, freely'}, {codes: ['CH'], status: 'yes, with a permit'}]};
const asks = country => ({asks: 'work_right', country});

test('the job\'s country comes from the search\'s own map; the question\'s named country wins', async () => {
  const storage = fresh();
  storage.writeText('data/geo.json', JSON.stringify({'berlin, germany': {kind: 'city', cc: 'DE'}, 'london': {kind: 'city', cc: 'GB'}}));
  const berlin = await permitCheck(storage, 'u', {table, locationOf: async () => 'Berlin,  Germany'});
  assert.equal(berlin(asks('')), 'covered');
  assert.deepEqual(berlin(asks('GB')), {missing: 'United Kingdom'}, 'a zone with no row is a detail to fill');
  assert.equal(berlin(asks('CH')), null, 'a permit is the fill\'s to judge');
  for (const verdict of [{asks: ''}, {asks: 'work_right'}, undefined]) assert.equal(berlin(verdict), null);
  const unknown = await permitCheck(storage, 'u', {table, locationOf: async () => 'Somewhere'});
  assert.equal(unknown(asks('')), null, 'no country for the job: as before');
});

test('a country outside the zones gets its row, to be asked once', async () => {
  const storage = fresh();
  const check = await permitCheck(storage, 'u', {table, locationOf: async () => ''});
  assert.deepEqual(check(asks('CA')), {missing: 'Canada'});
  for (let i = 0; i < 50 && !(await sections.read(storage)).eligibility.length; i += 1) await new Promise(done => setImmediate(done));
  assert.deepEqual((await sections.read(storage)).eligibility.map(line => line.label), ['Canada']);
});

test('the check lists what the table cannot say and drops what it answers, whatever was saved before', () => {
  const judged = {[keyOf('May you work there?')]: {reuse: 'reusable', covered_by: 'an old line', asks: 'work_right', country: ''}};
  const run = permit => missingOf(['May you work there?'], judged, [], () => '', new Set(), [], {permit});
  assert.deepEqual(run(() => 'covered').missing, []);
  assert.deepEqual(run(() => ({missing: 'United Kingdom'})).missing, [{kind: 'detail', label: 'United Kingdom', asked: 'May you work there?'}]);
  assert.equal(run(null).unjudged, 0);
  assert.deepEqual(run(null).missing, [], 'with nothing from the table the old saved line still covers it');
});

test('countries asked at the same time each get their row, and the rest of the Profile is untouched (Codex review on #5108)', async () => {
  const storage = fresh();
  await sections.save(storage, 'eligibility', [{label: 'Nationality', value: 'Romania'}]);
  await sections.save(storage, 'availability', [{label: 'Notice period', value: '2 months'}]);
  await Promise.all([askCountries(storage, ['CA']), askCountries(storage, ['AU']), askCountries(storage, ['JP', 'CA'])]);
  const all = await sections.read(storage);
  assert.deepEqual(all.eligibility.map(line => line.label), ['Nationality', 'Canada', 'Australia', 'Japan']);
  assert.deepEqual(all.availability.map(line => line.value), ['2 months']);
});

test('a permit verdict kept from before, which names no country, is judged once more', async () => {
  const storage = fresh(), question = 'Are you authorised to work in the location of the role?';
  storage.saveSettings({questionVerdicts: {[keyOf(question)]: {reuse: 'details', fact: 'Nationality', asks: 'work_right', v: 8, sig: 'Nationality', question}}});
  let asked = 0;
  const client = {messages: {create: async () => { asked += 1; return {stop_reason: 'end_turn', usage: {}, content: [{type: 'text', text: JSON.stringify({verdicts: [{label: question, verdict: 'reusable', covered_by: '', value: '', topic: 'right to work', fact: '', asks: 'work_right', country: '', sensitive: false, person_only: false, market_pay: false}]})}]}; }}};
  const judge = () => ensure(storage, [question], {facts: [{label: 'Nationality', value: 'Romania'}], answered: [], ai: {client}});
  assert.equal((await judge()).verdicts[keyOf(question)].country, '');
  await judge();
  assert.equal(asked, 1);
});

test('a location written as several parts is read part by part, and only one country counts (A101: "Berlin; Germany")', async () => {
  const storage = fresh();
  storage.writeText('data/geo.json', JSON.stringify({berlin: {kind: 'city', cc: 'DE'}, london: {kind: 'city', cc: 'GB'}}));
  const about = async at => (await permitCheck(storage, 'u', {table, locationOf: async () => at}))(asks(''));
  for (const at of ['Berlin; Germany', 'Berlin | Germany', 'Germany; Berlin']) assert.equal(await about(at), 'covered', at);
  for (const at of ['Berlin; London', 'Berlin; Somewhere', 'Remote']) assert.equal(await about(at), null, at);
});
