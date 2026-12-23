// Continue filling on a held Background form (owner, 18 Dec 2026, via coordinator 27; Codex on #4935): the hand-over stopped the page (backgroundChallenge sets its stop flag, and the
// page's fill refuses while it is set). Only a question hand-over lets the field's own document take the person's answer; a bot check stays stopped and nothing is written there, and a
// page that did not take every answer is stopped again. extension/background-apply.js answerHeld over a fictional chrome and page; no browser, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';

const SESSION = 'hp12345678';
let current = null;
const pick = (store, keys) => { const names = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys || {}); return Object.fromEntries(names.filter(name => name in store).map(name => [name, store[name]])); };
// One page (one document): its own window, kept between calls, so the stop flag a call sets is what the next call sees.
function page({takes = () => true, labels = ['Notice period', 'Salary']} = {}) {
  const ctx = {written: []};
  ctx.window = ctx;
  ctx.need = '';   // the page's "Needs you" words (data-jobadabra-needs)
  ctx.document = {documentElement: {getAttribute: () => ctx.need || null, removeAttribute: () => { ctx.need = ''; }}};
  ctx.__jobadabraStopped = true;   // as backgroundChallenge left it
  ctx.__jobadabraPanelForm = {clean: text => String(text).replace(/\s+/g, ' ').trim(), fields: () => labels.map(label => ({label})), flash() {}};
  ctx.__jobadabraFillOne = (label, value) => {   // page/propose.js over page/fill.js: refused while the page is stopped
    if (ctx.__jobadabraStopped) return {ok: false, error: 'Stopped by you.', stopped: true};
    if (!takes(label)) return {ok: false};
    ctx.written.push([label, value]);
    return {ok: true};
  };
  return vm.createContext(ctx);
}
globalThis.chrome = {
  storage: {local: {get: async keys => pick(current.local, keys), set: async value => { Object.assign(current.local, value); }},
    session: {get: async keys => pick(current.session, keys), set: async value => { Object.assign(current.session, value); }, remove: async () => {}}},
  tabs: {get: async id => (id === 7 ? {id: 7, url: current.local.backgroundApplySessions[SESSION].url, windowId: 3} : null)},
  scripting: {executeScript: async ({files, func, args = []}) => {
    if (files) return [];
    current.page.args = args;
    return [{result: vm.runInContext(`(${func.toString()})(...args)`, current.page), documentId: 'doc-1', frameId: 0}];
  }},
};

function install(t, {reason = 'incomplete_or_uncertain', takes, labels} = {}) {
  current = {page: page({takes, ...(labels ? {labels} : {})}), session: {'session:7': SESSION},
    local: {backgroundOwner: 'o1', workerUrl: 'http://127.0.0.1:47111', token: 'fictional',
      backgroundApplySessions: {[SESSION]: {session: SESSION, mode: 'fill', tab: 7, window: 3, url: `https://jobs.example.test/a#jobpilotto-fill=${SESSION}`, manualRequired: true, manualReason: reason}}}};
  t.mock.method(globalThis, 'fetch', async () => ({ok: true, status: 200, json: async () => ({ok: true})}));
  return current;
}
const sessions = async () => { await import('../../../../extension/background-apply.js'); return globalThis.__jobPilottoBackgroundSessions; };

test('a question hand-over: the answer goes into its field of the stopped page', async t => {
  const {page: held} = install(t);
  const done = await (await sessions()).answer(SESSION, [{label: 'Notice period', value: 'One month'}]);
  assert.deepEqual(done.map(each => [each.label, each.found, each.ok]), [['Notice period', true, true]]);
  assert.deepEqual(held.written, [['Notice period', 'One month']]);
});

test('a bot check, a Stop or a sign-in stays stopped: nothing is written and the page keeps its stop', async t => {
  for (const reason of ['captcha_runtime', 'stopped', 'sign_in_required']) {
    const {page: held} = install(t, {reason});
    const done = await (await sessions()).answer(SESSION, [{label: 'Notice period', value: 'One month'}]);
    assert.deepEqual(done.map(each => each.ok), [false], reason);
    assert.deepEqual([held.written, held.__jobadabraStopped], [[], true], reason);
  }
});

test('a page that did not take every answer is stopped again, as the hand-over left it', async t => {
  const {page: held} = install(t, {takes: label => label !== 'Salary'});
  const done = await (await sessions()).answer(SESSION, [{label: 'Notice period', value: 'One month'}, {label: 'Salary', value: '90000'}]);
  assert.deepEqual(done.map(each => [each.label, each.ok]), [['Notice period', true], ['Salary', false]]);
  assert.equal(held.__jobadabraStopped, true);
});

// A114: two questions with the same first 120 characters. The whole wording picks its own field; the cut key, as saved before, fills neither.
const LEAD = 'Please describe, with a concrete example from your own work, how you have designed a crawler that stays polite to the sites it';
const TWINS = [`${LEAD} reads while keeping its index fresh?`, `${LEAD} reads and what you would change today?`];
test('two long questions: the whole wording fills its own field, the cut key fills neither', async t => {
  const {page: held} = install(t, {labels: TWINS});
  const own = await (await sessions()).answer(SESSION, [{label: TWINS[1], value: 'second'}]);
  assert.equal(own[0].ok, true);
  assert.deepEqual(held.written, [[TWINS[1], 'second']]);
  const cut = await (await sessions()).answer(SESSION, [{label: TWINS[1].slice(0, 120), value: 'lost'}]);
  assert.deepEqual([cut[0].found, cut[0].ok, held.written.length], [false, false, 1]);
});

// A180 (live on 0.9.94, Nebius): the page's bubble kept naming the question the person had answered from the drawer, with other questions still open.
test('A180: an answer placed from the drawer takes down the "Needs you" words that name its question, and no other', async t => {
  for (const [need, left] of [['Notice period', ''], ['If hired, will you require sponsorship?', 'If hired, will you require sponsorship?']]) {
    const {page: held} = install(t);
    held.need = need;
    await (await sessions()).answer(SESSION, [{label: 'Notice period', value: 'One month'}], {more: true});
    assert.equal(held.need, left, need);
  }
});

test('A216: an answer kept during the check goes into its field once the check shows as done; nothing before', async t => {
  const {page: held, local} = install(t, {reason: 'captcha_runtime', labels: ['Location']});
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    const body = JSON.parse(init?.body || '{}');
    sent.push(body.action);
    return {ok: true, status: 200, json: async () => ({ok: true, ...(body.action === 'check-passed' ? {answers: [{label: 'Location', value: 'Geneva'}, {label: 'Not on this form', value: 'x'}, {label: 'I accept the terms', value: 'Yes'}, {label: 'Privacy notice', value: 'Yes'}]} : {})})};
  });
  const all = await sessions(), {setBackgroundReader} = await import('../../../../extension/background-apply.js');
  let read = null;
  setBackgroundReader({askKind: async () => null, readAgain: async () => { read = [...held.written]; }});
  local.backgroundApplySessions[SESSION].check = {doc: 'doc-1', judged: false};
  const captcha = {el: {}, filled: false, label: 'check', captcha: true}, fields = [captcha, {label: 'Location'}, {label: 'I accept the terms', el: {type: 'checkbox'}}, {label: 'Privacy notice', category: 'legal'}];   // words-ok: a made-up page's field
  held.__jobadabraPanelForm.fields = () => fields;
  held.__jobadabraPanelForm.isSyntheticCaptcha = field => field.captcha === true;   // words-ok: the panel reader's own name
  held.__jobadabraHeldCheck = new Set([captcha.el]);
  await all.checkLook(SESSION);
  assert.deepEqual([held.written, held.__jobadabraStopped, sent.includes('check-passed')], [[], true, false]);
  captcha.filled = true;
  await all.checkLook(SESSION);
  assert.deepEqual(held.written, [['Location', 'Geneva']], 'and no agreement is ticked by itself');
  assert.deepEqual(read, [['Location', 'Geneva']], 'before the form is read again');
});
