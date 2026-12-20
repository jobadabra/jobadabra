// Guard: privacy — the one same-job rule (renderer/same-job.js) and its callers: two jobs of one board page that differ only after "#" never share a session, a tailored CV or an Applied mark,
// and a site's own "#apply" stays the same job. Made-up jobs. The engine's side of the rule: tests/unit/sources/test_unlinked_jobs.py.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {beforeEach, test} from 'node:test';
import {jobAddress, jobKeyOf, sameJob} from '../../../renderer/same-job.js';
import {pageKey} from '../../../renderer/pages/jobs-state.js';
import {applyOne, formTabsAtHandOver} from '../../../lib/apply.js';
import * as cv from '../../../lib/cv.js';
import {isFormOf} from '../../../lib/form-address.js';
import {judgeConfirmation, sessionOfJob} from '../../../lib/server-pages.js';
import * as review from '../../../lib/review.js';
import * as terminals from '../../../lib/terminals.js';
import {withOwnJob} from '../../../lib/session-job.js';

const PAGE = 'https://board.example.test/jobs', NURSE = `${PAGE}#job:acme--nurse--madrid`, COOK = `${PAGE}#job:acme--cook--madrid`;
beforeEach(() => { terminals._reset(); review._reset(); });

test('what names a job after "#" is kept; a page anchor and our own tab marks are not', () => {
  for (const [a, b] of [[PAGE, `${PAGE}#apply`], [`${PAGE}/`, `${PAGE}#jobpilotto-fill=s1`], [PAGE, `${PAGE}#jp-read-abcd`], [NURSE, `${PAGE}/#job:acme--nurse--madrid`]]) assert.ok(sameJob(a, b), `${a} = ${b}`);
  for (const [a, b] of [[NURSE, COOK], [NURSE, PAGE], [`${PAGE}#/jobs/1`, `${PAGE}#/jobs/2`], [`${PAGE}#jp-0a1b2c3d4e5f`, `${PAGE}#jp-5f4e3d2c1b0a`], [`${PAGE}?id=1`, `${PAGE}?id=2`], ['', '']]) assert.ok(!sameJob(a, b), `${a} ≠ ${b}`);
  assert.deepEqual([jobAddress(`${PAGE}/#apply`), jobAddress(NURSE), jobKeyOf(`${PAGE}/`)], [`${PAGE}/`, NURSE, PAGE]);
  assert.equal(pageKey, jobKeyOf, 'the window\'s job key is the same rule');
});

const press = (url, id, ran = []) => applyOne({}, url, {company: 'Acme'}, {open: () => ({unref() {}}), focus: async () => 'tab', run: async (_, args) => { ran.push(args.at(-1)); }, id: () => id, release: async () => false});
test('Apply on two jobs of one page starts two sessions, each marked Applying under its own address; "#apply" reuses the job\'s session', async () => {
  const ran = [];
  const [one, two] = [await press(NURSE, 'n1', ran), await press(COOK, 'c1', ran)];
  assert.deepEqual([one.session.id, two.session.id], ['n1', 'c1']);
  assert.deepEqual(ran, [NURSE, COOK], 'the store is asked by the address it keeps the job under');
  assert.deepEqual([terminals.byUrl(NURSE).id, terminals.byUrl(COOK).id, terminals.byUrl(PAGE)], ['n1', 'c1', null]);
  assert.deepEqual(formTabsAtHandOver(terminals.list(), COOK).map(tab => tab.id), ['c1'], 'Claude taking over the cook closes no other job\'s tab');
  terminals.dropForm(COOK);
  assert.deepEqual(terminals.list().map(item => item.id), ['n1']);
  const plain = 'https://one.example.test/jobs/1';
  assert.equal((await press(plain, 'p1')).session.id, (await press(`${plain}#apply`, 'p2')).session.id);
});

test('a page address that cannot say which job it is belongs to no session; the tab\'s own mark does', async () => {
  await press(NURSE, 'n1'); await press(COOK, 'c1');
  assert.deepEqual([isFormOf(PAGE, NURSE), isFormOf(NURSE, PAGE), isFormOf(NURSE, NURSE), isFormOf(`${PAGE}#apply`, PAGE)], [false, false, true, true]);
  assert.equal(sessionOfJob(PAGE), '');
  assert.equal(review.sessionFor(terminals.list(), {url: PAGE, job: PAGE}), null);
  assert.equal(review.sessionFor(terminals.list(), {url: `${PAGE}#jobpilotto-fill=n1`, job: PAGE}).id, 'n1');
});

test('a confirmation marks the tab\'s own job Applied, never the other job of its page', async () => {
  await press(NURSE, 'n1'); await press(COOK, 'c1');
  const marked = [], storage = {settings: () => ({})};
  const confirm = body => judgeConfirmation(storage, {page: `${PAGE}/thanks`, ...body}, {judge: async () => ({confirmation: true, host: 'board.example.test', path: '/thanks'}), client: {}, mark: async url => { marked.push(url); return {ok: true}; }});
  await confirm({job: PAGE, session: 'n1'});
  await confirm({job: PAGE, session: 'c1'});
  await confirm({job: 'https://one.example.test/jobs/1', session: ''});
  assert.deepEqual(marked, [NURSE, COOK, 'https://one.example.test/jobs/1']);
});

test('each job gets its own tailored CV; the bare page gets none of them', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-same-job-')), storage = {path: (...parts) => path.join(dir, ...parts)};
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const folder = path.dirname(cv.pdfPath(storage, 'J1'));
  fs.mkdirSync(folder, {recursive: true});
  for (const [code, url] of [['J1', NURSE], ['J2', COOK]]) {
    fs.writeFileSync(path.join(folder, `${code}.json`), JSON.stringify({job: {code, url, company: 'Acme'}}));
    fs.writeFileSync(path.join(folder, `${code}.pdf`), '%PDF');
  }
  assert.deepEqual([cv.forUrl(storage, NURSE)?.job.code, cv.forUrl(storage, COOK)?.job.code, cv.forUrl(storage, PAGE)], ['J1', 'J2', null]);
});

test('the extension\'s ask for the CV or the kit is answered for its tab\'s own job; every other ask is left as it came', async () => {
  await press(NURSE, 'n1'); await press(COOK, 'c1'); await press('https://one.example.test/jobs/1', 'p1');
  const ask = (url, session) => `/extension/me?url=${encodeURIComponent(url)}${session ? `&session=${session}` : ''}`;
  assert.deepEqual([withOwnJob(ask(PAGE, 'n1')), withOwnJob(ask(PAGE, 'c1').replace('/me', '/kit'))], [ask(NURSE), ask(COOK).replace('/me', '/kit')]);
  for (const same of [ask(PAGE), ask(PAGE, 'gone'), ask('https://one.example.test/jobs/1/apply', 'p1'), '/extension/answer', '/extension/me']) assert.equal(withOwnJob(same), same);
});
