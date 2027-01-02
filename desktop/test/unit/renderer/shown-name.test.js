// The Jobs list, its search box and the iPhone's jobs say the employer's real name where the engine gave one; the stored name stays as it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import {rowModel} from '../../../renderer/job-row-model.js';
import {phoneLists} from '../../../lib/phone-lists.js';
import {applicationRows} from '../../../renderer/phone-view.js';
import {matches} from '../../../renderer/filter.js';
import {sorted} from '../../../renderer/jobs-view.js';

const NOW = Date.parse('2027-01-02T12:00:00Z'), NOW_ISO = new Date(NOW).toISOString();
const job = {company: 'Ably30', company_shown: 'Ably (UK)', title: 'Engineer', location: 'London', url: 'https://example.test/1', code: 'a1', status: 'saved', fit: 80};

test('the list row shows the real name, and the code where there is none', () => {
  assert.equal(rowModel(job).who.name, 'Ably (UK)');
  assert.equal(rowModel({...job, company_shown: undefined}).who.name, 'Ably30');
});

test('the iPhone copy carries the shown name', () => {
  const copy = phoneLists({jobs: [job], applying: []});
  assert.equal(copy.jobs[0].company, 'Ably (UK)');
});

test('an application at another address of the posting makes both lists say the stored name', () => {
  const none = () => null, elsewhere = 'https://ably.example/careers/engineer';
  const rows = applicationRows({jobs: [job], sent: [], waiting: [{code: 'b2', key: elsewhere, title: 'Engineer', company: 'Ably30', step: []}], stageOf: none, stepAt: none, sectionOf: () => '', buttonOf: () => ''});
  const copy = phoneLists({jobs: [job], applying: rows, now: NOW});
  assert.deepEqual([copy.jobs[0].company, copy.applying[0].company], ['Ably30', 'Ably30']);
});

test('an application whose own link carries the name keeps it on both lists', () => {
  const none = () => null;
  const rows = applicationRows({jobs: [job], sent: [{...job, applied_on: NOW_ISO}], waiting: [], stageOf: none, stepAt: none, sectionOf: () => '', buttonOf: () => ''});
  const copy = phoneLists({jobs: [job], applying: rows, now: NOW});
  assert.deepEqual([copy.jobs[0].company, copy.applying[0].company], ['Ably (UK)', 'Ably (UK)']);
});

test('where one company is not named alike on every job, both lists keep the stored one', () => {
  const other = {...job, code: 'c3', url: 'https://example.test/3', company_shown: undefined};
  const copy = phoneLists({jobs: [job, other], applying: [{id: 'z', url: '', stage: 'sent', title: 'Engineer', company: 'Ably30', location: '', sentAt: NOW_ISO}], now: NOW});
  assert.deepEqual([...copy.jobs, ...copy.applying].map(row => row.company), ['Ably30', 'Ably30', 'Ably30']);
});

test('a job of another title without a name takes none away', () => {
  const other = {...job, code: 'c3', title: 'Designer', url: 'https://example.test/3', company_shown: undefined};
  const copy = phoneLists({jobs: [job, other], applying: [{id: 'z', url: '', stage: 'sent', title: 'Engineer', company: 'Ably30', location: '', sentAt: NOW_ISO, company_shown: 'Ably (UK)'}], now: NOW});
  assert.deepEqual([...copy.jobs, ...copy.applying].map(row => row.company).sort(), ['Ably (UK)', 'Ably (UK)', 'Ably30']);
});

test('sorting by company goes by the name shown', () => {
  const rows = [{company: 'Zed', company_shown: 'Able'}, {company: 'Mid'}];
  assert.deepEqual(sorted(rows, 'company').map(row => row.company), ['Zed', 'Mid']);
});

test('search finds either name, and a company with its place as before', () => {
  assert.ok(matches(job, 'ably30 london') && matches(job, 'ably (uk)'));
  assert.ok(matches({...job, company_shown: undefined}, 'ably30 london'));
});
