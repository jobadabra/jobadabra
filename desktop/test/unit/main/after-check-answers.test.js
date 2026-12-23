// A216 (seen live 22 Dec 2026): Use on a form held at a site's check said "Could not fill it in". The answer is kept with its application, the page is asked nothing, and it goes out once.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {checkStep} from '../../../lib/check-resume.js';
import {createKeptForms, keptFormsFor} from '../../../lib/kept-forms.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import * as review from '../../../lib/review.js';
import {registerSessionHandlers} from '../../../lib/session-handlers.js';
import * as terminals from '../../../lib/terminals.js';

const id = 'held-1', url = 'https://jobs.example.test/roles/9', label = 'Location';
const AT_CHECK = {state: 'manual_submit_required', manualOverride: true, reason: 'captcha_runtime', submittedAt: 0};   // words-ok: our own hand-off reason id
function rig(t, background, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-after-check-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  review._reset(); terminals._reset();
  terminals.startForm({id, url, company: 'Fictional Studio'});
  const handlers = new Map(), lines = [], storage = {dir, path: name => path.join(dir, name), settings: () => ({})}, never = async () => assert.fail('nothing is learned before the form took it');
  registerSessionHandlers({ipcMain: {handle: (name, run) => handlers.set(name, run)}, storage, appLog: (...line) => lines.push(line), review, learnUse: {remember: never, save: never}});
  const keeperOf = kept => createFormKeeper({kept, page: async () => null, send: async () => {}});
  const keeper = keeperOf(keptFormsFor(storage));
  const step = payload => checkStep(payload, {item: {id, url}, owner: 'o', stopped: false, cache() {}, waitingAnswers: keeper.waitingAnswers, checks: {still() {}, passed() {}}, store: {afterCheck: async () => ({check: {again: 1, solved: true}})}});
  const report = () => (review.report([terminals.get(id)], {url, session: id, tab: 4, boot: 'held', total: 2, left: 1, pending: [label], ...extra}).commands || []).filter(command => command.fill);
  report();
  terminals.record(id).background = background;
  return {lines, step, report, keeper, use: (value, field = label) => handlers.get('sessionFillField')({}, id, field, value),
    restarted: () => { const kept = createKeptForms(path.join(dir, 'kept-forms')); return {kept, keeper: keeperOf(kept)}; }};
}

test('Use at a check keeps the answer and asks the page nothing; the pass hands over the last one, kept until it is written', async t => {
  const r = rig(t, AT_CHECK);
  assert.deepEqual(await r.use('Zurich'), {ok: true, afterCheck: true});
  assert.deepEqual(await r.use('Geneva'), {ok: true, afterCheck: true});
  assert.deepEqual(r.report(), [], 'the page is asked nothing while the check stands');
  assert.doesNotMatch(JSON.stringify(r.lines), /Geneva|Zurich/);
  assert.deepEqual(await r.step({action: 'check-still', acted: true}), {ok: true}, 'a check that still asks takes nothing');
  const pass = () => r.step({action: 'check-passed', solved: true}), given = [{label, value: 'Geneva'}];
  assert.deepEqual(await pass(), {ok: true, answers: given});
  assert.deepEqual(await pass(), {ok: true, answers: given}, 'a pass the extension refused (a Stop at that moment) lost nothing');
  await r.use('Lausanne');
  r.keeper.answersPlaced(id, given);
  assert.deepEqual(r.keeper.waitingAnswers(id), [{label, value: 'Lausanne'}], 'a newer answer is not taken back by the older one\'s report');
  r.keeper.answersPlaced(id, [{label, value: 'Lausanne'}]);
  assert.deepEqual(await pass(), {ok: true}, 'written: never a second time');
});

test('it survives a restart of the app: handed over by the next pass, or typed as the person\'s own when the form is reopened, never both', async t => {
  const r = rig(t, AT_CHECK);
  await r.use('Geneva');
  assert.deepEqual(r.restarted().keeper.waitingAnswers(id), [{label, value: 'Geneva'}]);
  await r.use('Geneva');
  const {kept, keeper} = r.restarted();
  kept.save(id, url, {url, snapshot: {fields: [{id: 'loc', name: 'loc', type: 'text', label, value: 'Zurich'}], files: []}});
  await keeper.launch({session: id, url}, {restoredAt: 1}, 'queued');
  assert.deepEqual(kept.theirsFor(url)?.values.map(each => each.value), ['Geneva']);
  assert.deepEqual(keeper.waitingAnswers(id), [], 'not a second time after the check');
});

test('Cancel deletes it; a Stop keeps it, as the rest of the form', async t => {
  const r = rig(t, AT_CHECK);
  await r.use('Geneva');
  r.keeper.settle(id, {manualOverride: true, reason: 'stopped'});
  assert.equal(r.restarted().keeper.waitingAnswers(id).length, 1);
  await r.use('Geneva');
  r.keeper.settle(id, {manualOverride: true, reason: 'cancelled'});
  assert.deepEqual(r.keeper.waitingAnswers(id), []);
  assert.deepEqual(r.restarted().keeper.waitingAnswers(id), []);
});

test('an agreement is never kept: its tick is the person\'s own press', async t => {
  const agree = 'I accept the privacy notice', r = rig(t, AT_CHECK, {pending: [label, agree], manual: [agree]});
  assert.deepEqual(await r.use('Yes', agree), {ok: false});
  assert.deepEqual(r.keeper.waitingAnswers(id), []);
});

test('a question hand-over, or a check that came after a Submit, is not kept: the page is asked at once, as before', async t => {
  for (const background of [{...AT_CHECK, reason: 'incomplete_or_uncertain'}, {...AT_CHECK, submittedAt: 5}]) {
    const r = rig(t, background);
    void r.use('Geneva');
    assert.equal(r.report().length, 1);
  }
});
