// The counts of one application, sent with the technical reports (the /privacy paragraph the owner approved, 23 Dec 2026).
// Guard: privacy — without it a count could leave with Technical reports off, or carry something the paragraph does not name.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applicationFields, sendHeld} from '../../../lib/application-counts.js';
import {createApplicationReport} from '../../../lib/application-report.js';
import {notForSentry} from '../../../lib/nameless.js';
import {createReliabilityRecords} from '../../../lib/reliability-records.js';
import {create} from '../../../lib/telemetry.js';

const URL_A = 'https://boards.greenhouse.io/samclinic/jobs/77';
function memory(settings = {}) {
  const files = new Map();
  return {files, readText: name => files.get(name) || '', writeText: (name, text) => files.set(name, text), settings: () => settings, saveSettings: patch => Object.assign(settings, patch)};
}
const facts = storage => createReliabilityRecords({storage}).outcome({session: 's1', url: URL_A, mode: 'background', ended: 'handed', reason: 'required-question'});
const chain = {filled: 9, corrected: 1, from: {details: 4, kit: 3, ai: 1, setting: 0}, held: {our_mark: 1}, offered: {proposed: 2}};

test('the listed counts and fixed words leave, and the job is a random number', () => {
  const storage = memory(), mine = facts(storage);
  assert.match(mine.job, /^[a-f]{16}$/);
  assert.equal(facts(storage).job, mine.job);   // filled twice counts once
  assert.deepEqual(applicationFields({facts: mine, mode: 'apply-for-me', chain}),
    {job: mine.job, mode: 'full-automation', step: true, problems: [], filled: 9, corrected: 1, from: chain.from, held: chain.held});
  assert.deepEqual(applicationFields({facts: mine, mode: 'standard', chain: null}), {job: mine.job, mode: 'standard', step: true, problems: []});
  assert.equal(applicationFields({facts: undefined, mode: 'standard', chain}), null);
});

test('queued whole for the website, never for Sentry, and not at all with Technical reports off', () => {
  const on = memory({telemetryId: 'install-aaaa'}), fields = applicationFields({facts: facts(on), mode: 'background', chain});
  const sent = create(on, {version: '1.0.0'}).record('application', {...fields, job: 'abcdefabcdefabcd'});
  assert.deepEqual([sent.kind, sent.job, sent.from, sent.held, sent.filled], ['application', 'abcdefabcdefabcd', chain.from, chain.held, 9]);
  assert.equal(notForSentry('application', fields), true);
  assert.equal(notForSentry('learning', {}), true);
  const off = memory({telemetry: false});
  assert.equal(create(off, {version: '1.0.0'}).record('application', fields), null);
  assert.equal(off.files.size, 0);
});

test('the app counts an application when it ends, not while it is at work', () => {
  const told = [], report = createApplicationReport({track: () => {}, record: facts => ({job: 'abcdefabcdefabcd', step: false, problems: [], asked: facts.ended}), counted: each => told.push([each.facts.asked, each.mode]), soon: run => run()});
  const view = {id: 's1', kind: 'form', url: URL_A, startedAt: '2026-12-23T09:00:00.000Z', background: {state: 'filling', mode: 'auto'}};
  report.session('update', view);
  assert.deepEqual(told, []);
  report.session('update', {...view, background: {state: 'receipt_confirmed', mode: 'auto'}});
  assert.deepEqual(told, [['sent', 'full-automation']]);
});

const form = {fields_from_profile: 6, fields_needed_person: 2, fields_needed_why: {not_known: 1, proposed: 1, click_failed: 0}, fields_guessed: 3, fields_unjudged: 1, fields_changed: 1,
  learned_gained: 2, learned_matched: 4, learned_conflict: 1, asks_added: 1, asks_again: 0};

test('what was learned leaves under the names the paragraph has; the other counts stay here', () => {
  const fields = applicationFields({facts: {job: 'abcdefabcdefabcd', step: false, problems: []}, mode: 'standard', chain: null, form});
  assert.deepEqual(fields.about, {profile: 6, needed: 2, not_known: 1, proposed: 1, click_failed: 0, again: 0});
  assert.deepEqual(fields.learned, {gained: 2, matched: 4, added: 1});
  assert.doesNotMatch(JSON.stringify(fields), /guess|unjudged|changed|conflict/);
  const nobody = applicationFields({facts: {job: 'abcdefabcdefabcd', step: false, problems: []}, mode: 'standard', chain: null, form: {fields_from_profile: 0, fields_needed_person: 0, fields_needed_why: {not_known: 0}, fields_unjudged: 4}});
  assert.equal(nobody.about, undefined);   // nothing judged: unknown, never 0 of 0
});

test('what the profile holds leaves once a day, only with Technical reports on, and again after a page that could not be read', async () => {
  const held = {records_confirmed: 30, records_new: 5, records_guess: 1, records_conflict: 0, asks_open: 3}, sent = [], storage = memory();
  let on = false, broken = false;
  const send = now => sendHeld({storage, enabled: () => on, record: (kind, fields) => sent.push([kind, fields]), recordsHeld: async () => { if (broken) throw new Error('offline'); return held; }, now});
  const day1 = Date.parse('2026-12-23T09:00:00Z');
  await send(day1);
  assert.deepEqual(sent, []);
  on = true; broken = true;
  await send(day1);
  assert.deepEqual(sent, []);
  broken = false;
  await send(day1);
  await send(day1 + 3_600_000);
  assert.deepEqual(sent, [['learning', {held: {confirmed: 30, fresh: 5, guess: 1, contradiction: 0}, open: 3}]]);
  await send(day1 + 86_400_000);
  assert.equal(sent.length, 2);
});
