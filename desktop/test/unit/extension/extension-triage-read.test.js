// A triage read in the hidden browser looks at the form and reports it; it never fills, never hands a page to the person, and closes its own tab (extension/background-apply.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import vm from 'node:vm';

const SESSION = 'tr12345678';

// background-apply.js builds its session runner once and keeps the `chrome` it saw first: one chrome for the whole file, its state reset per test.
let current = null;
const pick = (store, keys) => { const names = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys || {}); return Object.fromEntries(names.filter(name => name in store).map(name => [name, store[name]])); };
globalThis.chrome = {
  storage: {local: {get: async keys => pick(current.local, keys), set: async value => { Object.assign(current.local, value); }}, session: {get: async keys => pick(current.session, keys), set: async value => { Object.assign(current.session, value); }, remove: async () => {}}},
  tabs: {get: async id => (id === 7 ? {id: 7, url: current.local.backgroundApplySessions[SESSION].url, windowId: 3} : null), remove: async id => { current.removed.push(id); }},
  scripting: {executeScript: async ({files, func, args = []}) => {
    if (files) { current.files.push(...files); return []; }
    const window = {__jobadabraDescribeForm: async () => current.form, __jobadabraCheckboxQuestions: () => [],
      __jobadabraProfileEntries: (rows, profile) => rows.filter(row => profile[row.field]).map(row => ({field: row.field})), __jobadabraPageText: () => 'Fictional form'};
    return [{result: await vm.runInNewContext(`(${func.toString()})(...args)`, {window, args})}];
  }},
};

function install(t, {mode = 'read', form = [{field: 'a', required: true, type: 'text'}], answers = [], fail = false, dropped = false, contact = {}} = {}) {
  current = {form, files: [], removed: [], posted: [], session: {'session:7': SESSION},
    local: {backgroundOwner: 'o1', workerUrl: 'http://127.0.0.1:47111', token: 'fictional', backgroundApplySessions: {[SESSION]: {session: SESSION, mode, tab: 7, window: 3, url: `https://jobs.example.test/a#jobpilotto-fill=${SESSION}`, manualRequired: false}}}};
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    current.posted.push({url: String(url), body: JSON.parse(init?.body || '{}')});
    if (url.endsWith('/extension/answer') && fail) throw new Error('fictional failure');
    const reply = url.includes('/extension/me?') ? {contact} : url.endsWith('/extension/answer') ? (dropped ? null : {answers}) : {ok: true};
    return {ok: true, status: 200, json: async () => reply};
  });
  return current;
}

test('a form the judge answered is reported with its flags, and the read tab is closed', async t => {
  const {removed, posted} = install(t);
  const {backgroundFormReady} = await import('../../../../extension/background-apply.js');
  const done = await backgroundFormReady({id: 7, url: 'https://jobs.example.test/a'}, 0, {answer: 'needs_person', botCheck: false, loginWall: true, accountCreation: false});
  assert.equal(done, true, 'the flow ends here: nothing is typed or pressed');
  assert.deepEqual(posted.map(call => [call.url.endsWith('/extension/background-apply'), call.body.action, call.body.session, call.body.loginWall]), [[true, 'triage-read', SESSION, true]]);
  assert.deepEqual(removed, [7]);
});

test('a bot check and a page that is not a form are reported without asking the judge, and the tab is closed', async t => {
  const {removed, posted} = install(t);
  const {backgroundRead} = await import('../../../../extension/background-apply.js');
  assert.equal(await backgroundRead({id: 7, url: 'https://jobs.example.test/a'}, {kind: {botCheck: true}, role: 'form'}), true);
  assert.equal(posted[0].body.botCheck, true);
  assert.equal(await backgroundRead({id: 7, url: 'https://jobs.example.test/a'}, {kind: {}, role: 'posting'}), true);
  assert.equal(posted[1].body.unreadable, true);
  assert.deepEqual(removed, [7, 7]);
});

test('the page hand-off stands down for a read: a bot check or an account page never opens a window for the person', async t => {
  const {posted} = install(t);
  const {backgroundPage} = await import('../../../../extension/background-apply.js');
  assert.equal(await backgroundPage(7, 'account', true), false);
  assert.deepEqual(posted, [], 'no manual request, no reveal');
});

// Why (13 Dec 2026): on a page with a password box the panel's own message handed the read over before the read had looked: its window was shown, the read stopped, and the app waited 30 s for nothing.
test('a hand-over asked by the panel or a watcher stands down for a read: it goes on, and no window is shown', async t => {
  const {posted, local} = install(t);
  const {backgroundChallenge, backgroundMayFill} = await import('../../../../extension/background-apply.js');
  assert.equal(await backgroundChallenge(7, 'sign_in_required'), false);
  assert.deepEqual([posted, local.backgroundApplySessions[SESSION].manualRequired === true, await backgroundMayFill(7)], [[], false, true]);
});

test('a tab that is not a read is left alone by the read hook', async t => {
  const {posted} = install(t, {mode: 'fill'});
  const {backgroundRead} = await import('../../../../extension/background-apply.js');
  assert.equal(await backgroundRead({id: 7, url: 'https://jobs.example.test/a'}, {kind: {botCheck: true}, role: 'form'}), false);
  assert.deepEqual(posted, []);
});

test('a poll that names a read the app ended (Cancel, a timeout) closes that read tab, and a later poll with none closes nothing (#2624)', async t => {
  const {removed} = install(t);
  t.mock.method(globalThis, 'fetch', async () => ({ok: true, status: 200, json: async () => ({ok: true, jobs: [], checks: [], handoffs: [], closes: [{session: SESSION}]})}));
  const {pollBackgroundApply} = await import('../../../../extension/background-apply.js');
  await pollBackgroundApply({workerUrl: 'http://127.0.0.1:47111', token: 'fictional'});
  assert.deepEqual(removed, [7], 'the page the app stopped waiting for is closed');
  t.mock.method(globalThis, 'fetch', async () => ({ok: true, status: 200, json: async () => ({ok: true, jobs: [], checks: [], handoffs: [], closes: []})}));
  await pollBackgroundApply({workerUrl: 'http://127.0.0.1:47111', token: 'fictional'});
  assert.deepEqual(removed, [7], 'an empty closes list leaves the tabs alone');
});

const fillable = {answer: 'needs_person', botCheck: false, loginWall: false, accountCreation: false};
for (const [name, extra, expected] of [
  ['saved answers', {answers: [{field: 'a', use: 'fill', fact: 'other_saved', category: 'normal'}]}, true],
  ['proposal', {answers: [{field: 'a', use: 'propose', fact: 'none'}]}, false],
  ['failed call', {fail: true}, null],
  ['dropped call', {dropped: true}, null],
  ['no fields', {form: []}, null],
  ['unreadable form', {form: null}, null],
  ['profile contact only', {form: [{field: 'first_name', required: true}], contact: {first_name: 'Ada'}}, true],
]) test(`a read reports ${name} from its plan and always closes without input`, async t => {
  const state = install(t, extra);
  const {backgroundFormReady} = await import('../../../../extension/background-apply.js');
  assert.equal(await backgroundFormReady({id: 7, url: 'https://jobs.example.test/a'}, 0, fillable), true);
  const report = state.posted.find(call => call.body.action === 'triage-read');
  assert.equal(report.body.allFactsSaved, expected);
  assert.deepEqual(state.removed, [7]);
  const answerCalls = state.posted.filter(call => call.url.endsWith('/extension/answer'));
  assert.equal(answerCalls.length, ['no fields', 'unreadable form', 'profile contact only'].includes(name) ? 0 : 1);
  if (answerCalls.length) assert.equal(answerCalls[0].body.fields[0].field, 'a');
  assert.ok(state.files.includes('page/fill.js'), 'the shared form reader is prepared');
  assert.ok(state.posted.every(call => /\/extension\/(me\?|aliases|answer|background-apply|fill-settings)/.test(call.url)), 'no fill or upload route');   // fill-settings: the app's switches, a read (extension/fill-settings.js)
});

for (const judgment of [{...fillable, answer: 'blocked'}, {...fillable, answer: 'unsure'}, {...fillable, botCheck: true}, {...fillable, loginWall: true}, {...fillable, accountCreation: true}, {answer: 'ready'}]) test(`a non-fillable judgment skips the plan: ${JSON.stringify(judgment)}`, async t => {
  const state = install(t);
  const {backgroundFormReady} = await import('../../../../extension/background-apply.js');
  await backgroundFormReady({id: 7, url: 'https://jobs.example.test/a'}, 0, judgment);
  assert.equal(state.posted.length, 1);
  assert.equal(state.posted[0].body.allFactsSaved, null);
  assert.deepEqual(state.files, []);
  assert.deepEqual(state.removed, [7]);
});

test('a read never starts the speculative early answer call before its form judge', async t => {
  const state = install(t);
  const {askEarly} = await import('../../../../extension/flow.js');
  assert.equal(await askEarly({id: 7, url: 'https://jobs.example.test/a'}, state.local), false);
  assert.deepEqual(state.posted, []);
  assert.deepEqual(state.files, []);
});

test('the owned browser poll command uses the same ownership-checked poll as the report alarm', async t => {
  const state = install(t);
  await import('../../../../extension/background-apply.js');
  assert.equal(await globalThis.__jobPilottoBackgroundSessions.poll(), true);
  assert.deepEqual(state.posted.map(call => call.body.action), ['poll']);
  delete state.local.backgroundOwner;
  await assert.rejects(() => globalThis.__jobPilottoBackgroundSessions.poll(), /poll/);
  assert.deepEqual(state.posted.map(call => call.body.action), ['poll'], 'an ordinary browser cannot poll background applications');
});


test('a forced poll waits for an in-flight alarm then makes its own extension request', async t => {
  install(t);
  const {pollBackgroundApply} = await import('../../../../extension/background-apply.js');
  let release, entered, calls = 0, settled = false;
  const held = new Promise(resolve => { release = resolve; }), opened = new Promise(resolve => { entered = resolve; });
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) { entered(); await held; }
    return {ok: true, status: 200, json: async () => ({ok: true})};
  });
  const alarm = pollBackgroundApply(current.local);
  await opened;
  const forced = globalThis.__jobPilottoBackgroundSessions.poll().then(value => { settled = true; return value; });
  await new Promise(resolve => setImmediate(resolve));
  const wasSettled = settled;
  release();
  await alarm;
  assert.equal(await forced, true);
  assert.equal(wasSettled, false, 'no success acknowledgement while another poll is in flight');
  assert.equal(calls, 2, 'the forced poll made a new request after the alarm');
});

// #3519: the app learns which step a read is on; the report is the last thing posted and a step post never waits for or fails the read.
test('a usable form posts planning before its report, and a step post the app never answers does not lose the read', async t => {
  const {posted, removed} = install(t);
  const {backgroundFormReady} = await import('../../../../extension/background-apply.js');
  const answered = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (body.action === 'triage-step') { posted.push({url: String(url), body}); throw new Error('the app did not answer'); }
    return answered(url, init);
  });
  await backgroundFormReady({id: 7, url: 'https://jobs.example.test/a'}, 0, {answer: 'ready', botCheck: false, loginWall: false, accountCreation: false});
  assert.deepEqual(posted.filter(call => ['triage-step', 'triage-read'].includes(call.body.action)).map(call => [call.body.action, call.body.step]), [['triage-step', 'planning'], ['triage-read', undefined]]);
  assert.deepEqual(removed, [7], 'the read still ended and closed its tab');
});

test('a page that is a form posts judging before the judge is asked, and a bot check or a page that is not a form posts no step', async t => {
  const {posted} = install(t);
  const {backgroundRead} = await import('../../../../extension/background-apply.js');
  await backgroundRead({id: 7, url: 'https://jobs.example.test/a'}, {kind: {botCheck: true}, role: 'form'});
  await backgroundRead({id: 7, url: 'https://jobs.example.test/a'}, {kind: {}, role: 'posting'});
  assert.deepEqual(posted.filter(call => call.body.action === 'triage-step'), []);
  await backgroundRead({id: 7, url: 'https://jobs.example.test/a'}, {kind: {}, role: 'form'}).catch(() => {});
  assert.deepEqual(posted.filter(call => call.body.action === 'triage-step').map(call => call.body.step), ['judging']);
});

// #3519: the light look. A read tab reports the look's verdict and closes; any other tab is left alone and its look is never run.
test('a read tab reports the look\'s verdict and is closed; a look that throws is reported unreadable', async t => {
  const {posted, removed} = install(t);
  const {backgroundLook} = await import('../../../../extension/background-apply.js');
  assert.equal(await backgroundLook({id: 7, url: 'https://jobs.example.test/a'}, async () => ({look: {role: 'form'}, simple: true, why: ''})), true);
  assert.deepEqual(posted.filter(call => call.body.action === 'triage-read').map(call => [call.body.simple, call.body.why]), [[true, '']]);
  assert.equal(await backgroundLook({id: 7, url: 'https://jobs.example.test/a'}, async () => { throw new Error('the page broke the look'); }), true);
  assert.equal(posted.filter(call => call.body.action === 'triage-read')[1].body.unreadable, true, 'the app never waits out its timeout for a look that failed');
  assert.deepEqual(removed, [7, 7]);
});

// 8 Nov 2026 (owner: "almost no live updates"): the dialog and app.log hear each page a read looks at and its Apply press, so a read that goes quiet names where.
test('a read tab tells the app it is looking before the look runs, and the look\'s own steps (its Apply press) reach the app too', async t => {
  const {posted} = install(t);
  const {backgroundLook} = await import('../../../../extension/background-apply.js');
  await backgroundLook({id: 7, url: 'https://jobs.example.test/a'}, async told => { told('pressing'); return null; });
  await new Promise(resolve => setImmediate(resolve));   // the steps are never waited for: let their posts land
  assert.deepEqual(posted.map(call => [call.body.action, call.body.step]), [['triage-step', 'looking'], ['triage-step', 'pressing']], 'a look whose tab moved on reports no verdict, only its steps');
});

test('a tab that is not a read never runs the look', async t => {
  const {posted} = install(t, {mode: 'fill'});
  const {backgroundLook} = await import('../../../../extension/background-apply.js');
  let ran = false;
  assert.equal(await backgroundLook({id: 7, url: 'https://jobs.example.test/a'}, async () => { ran = true; return {simple: true}; }), false);
  assert.equal(ran, false);
  assert.deepEqual(posted, []);
});

// #3711 (10 Nov 2026): the LinkedIn read's own hidden browser has no owner; without its reads-only key a worker with no owner fills like the person's own extension.
test('a reads-only hidden browser never fills any tab; the same worker without the key would (positive control)', async t => {
  const state = install(t);
  delete state.local.backgroundOwner;
  const {backgroundMayFill} = await import('../../../../extension/background-apply.js');
  assert.equal(await backgroundMayFill(7), true, 'positive control: no owner and no key fills like the person\'s own extension');
  state.local.backgroundReadsOnly = true;
  assert.equal(await backgroundMayFill(7), false);
  assert.equal(await backgroundMayFill(99), false);
});

// Why (13 Dec 2026): nothing said whether a read's tab came late or its page did not answer.
test('the app hears when a read\'s tab exists, and when its window could not be opened', async t => {
  for (const [opens, expected] of [[true, {action: 'triage-step', step: 'opened'}], [false, {action: 'triage-read', unreadable: true, opened: false}]]) {
    const state = install(t);
    state.local.backgroundApplySessions = {};
    const session = opens ? 'trnew00001' : 'trnew00002', url = `https://jobs.example.test/b#jobpilotto-fill=${session}`;
    globalThis.chrome.tabs.query = async () => [];
    globalThis.chrome.windows = {create: async () => (opens ? {id: 4, tabs: [{id: 8, url}]} : null)};
    t.mock.method(globalThis, 'fetch', async (_url, init) => {
      const body = JSON.parse(init?.body || '{}'); state.posted.push(body);
      return {ok: true, status: 200, json: async () => (body.action === 'poll' ? {ok: true, jobs: [{session, url, mode: 'read'}], checks: [], handoffs: [], closes: []} : {ok: true})};
    });
    const {pollBackgroundApply} = await import('../../../../extension/background-apply.js');
    await pollBackgroundApply({workerUrl: 'http://127.0.0.1:47111', token: 'fictional'});
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(state.posted.filter(body => body.action !== 'poll' && !body.entries), [{owner: 'o1', session, ...expected}]);
    const refused = state.posted.flatMap(body => body.entries || []).filter(entry => entry.text === 'a start was refused' && entry.fields.session === session);
    assert.deepEqual(refused.map(entry => entry.fields.reason), opens ? [] : ['hidden browser window could not be opened'], 'a refused start says why');
  }
});

test('the desktop worker bridge reveals a named field and binds the same owned tab after a redirect', async t => {
  const {chrome} = globalThis;
  const state = install(t, {mode: 'fill'});
  const address = 'https://forms.example.test/resolved#careers';
  state.session['armed:7'] = true;
  t.mock.method(chrome.tabs, 'get', async id => ({id, url: address, windowId: 3}));
  chrome.windows = {update: async id => ({id})};
  chrome.debugger = {getTargets: async () => [{tabId: 7, id: 'owned-page', type: 'page'}]};
  t.after(() => { delete chrome.windows; delete chrome.debugger; });
  const calls = [];
  t.mock.method(chrome.scripting, 'executeScript', async ({target, args}) => {
    calls.push([target, args]);
    return [{documentId: 'owned-document', result: 1}];
  });
  await import('../../../../extension/background-apply.js');
  const bridge = globalThis.__jobPilottoBackgroundSessions;
  assert.equal(await bridge.reveal(SESSION), true, 'legacy window reveal still returns a boolean');
  assert.deepEqual(await bridge.reveal(SESSION, 'Work location'), {ok: true, found: true});
  assert.deepEqual(calls, [
    [{tabId: 7, allFrames: true}, ['Work location', {}, 'label', false]],
    [{tabId: 7, documentIds: ['owned-document']}, ['Work location', {}, 'label', true]],
  ]);
  assert.deepEqual(await bridge.targetsFor([SESSION, 'missing']), [[SESSION, 'owned-page']]);
  delete state.session['armed:7'];
  assert.deepEqual(await bridge.targetsFor([SESSION]), [], 'without a session mark or armed binding the tab is no longer trusted');
});

// Why (21 Dec 2026, owner: "Yes, Ready to send (Recommended)"): only the judge knows which page is the last, and a finished AI answer lets a Background form be ready there alone.
test('the check before Ready to send is told which page of the form the judge saw', async t => {
  install(t, {mode: 'fill'});
  const {backgroundFormReady} = await import('../../../../extension/background-apply.js'), asked = [];
  t.mock.method(globalThis.chrome.scripting, 'executeScript', async ({func, args = []}) => { if (func?.name === 'submissionPage') asked.push(args[1]); return [{result: null}]; });
  for (const step of ['final', 'middle', undefined]) {
    current.local.backgroundApplySessions[SESSION].manualRequired = false;
    await backgroundFormReady({id: 7, url: 'https://jobs.example.test/a'}, 0, {answer: 'ready', step, submitControl: 'Send', nextControl: 'Next', botCheck: false, background: {proof: 'p'}}).catch(() => {});
  }
  assert.deepEqual(asked.map(({control, mode, step}) => [control, mode, step]), [['Send', 'fill', 'final'], ['Next', 'fill', 'middle'], ['Send', 'fill', '']]);
});

// Why (review on #5112): the frame was saved only past the robot-check branch, so a check solved in an embedded form was judged again on the page around it.
test('a robot check in an embedded form keeps that frame for the judgment after it', async t => {
  install(t, {mode: 'fill'});
  const {backgroundFormReady} = await import('../../../../extension/background-apply.js');
  await backgroundFormReady({id: 7, url: 'https://jobs.example.test/a'}, 4, {answer: 'needs_person', botCheck: true}).catch(() => {});
  assert.equal(current.local.backgroundApplySessions[SESSION].frameId, 4);
});

// Why (22 Dec 2026, CI: "a site that asks again" red, then forced): a read of the check's page was still handing over when the person had passed it. The app counted "asked again" and refused every later pass.
const HELD = {manualRequired: true, manualReason: 'captcha_preflight', revealedAt: 1};
const manuals = posted => posted.filter(call => call.body.action === 'manual').length;

test('a hand-over the person\'s pass overtook holds nothing and is not told to the app', async t => {
  const {posted, local} = install(t, {mode: 'fill'});
  const row = () => local.backgroundApplySessions[SESSION];
  const {backgroundChallenge} = await import('../../../../extension/background-apply.js');
  // The order forced: the pass lands after this hand-over began, before it holds the row.
  const get = globalThis.chrome.storage.local.get;
  t.mock.method(globalThis.chrome.storage.local, 'get', async keys => {
    const found = await get(keys);
    if (found.backgroundApplySessions) row().resumedAt = Date.now() + 1;   // clock: relative to the hand-over that has just begun
    return found;
  });
  assert.equal(await backgroundChallenge(7, 'captcha_preflight'), true, 'the stale read stops there');
  assert.deepEqual([row().manualRequired === true, manuals(posted)], [false, 0]);
});

test('a second hand-over of a check the app was told about is not sent again; one it never heard is', async t => {
  const {posted, local} = install(t, {mode: 'fill'});
  const row = () => local.backgroundApplySessions[SESSION];
  const {backgroundChallenge} = await import('../../../../extension/background-apply.js');
  Object.assign(row(), HELD, {told: false});
  await backgroundChallenge(7, 'captcha_preflight');
  assert.deepEqual([manuals(posted), row().told], [1, true], 'the app heard it now');
  await backgroundChallenge(7, 'captcha_preflight');
  assert.equal(manuals(posted), 1);
  await backgroundChallenge(7, 'captcha_runtime');
  assert.equal(manuals(posted), 2, 'a check on the form after one before it is news (review on #5136)');
  row().manualReason = 'captcha_runtime';
  await backgroundChallenge(7, 'captcha_preflight');
  await backgroundChallenge(7, 'captcha_runtime');
  assert.equal(manuals(posted), 2);
  await backgroundChallenge(7, 'sign_in_required');
  assert.equal(manuals(posted), 3, 'another kind of hand-over still reaches the app');
});

// Why (22 Dec 2026, main red, run 50911593582, "Check again", via coordinator 27): a page read that began while the check stood answered after the person's pass, and its hand-over
// was timed from when it reached the hand-over, so it held the passed page again. A read's hand-over is timed from when the read began.
test('a page read that began before the person\'s pass and answers after it holds nothing', async t => {
  const {posted, local} = install(t, {mode: 'fill'});
  const row = () => local.backgroundApplySessions[SESSION];
  const {backgroundPage} = await import('../../../../extension/background-apply.js');
  const readBegan = Date.now() - 5000;   // clock: relative the extension's real clock is compared with this start
  Object.assign(row(), {manualRequired: false, manualReason: '', resumedAt: Date.now() - 1000});   // clock: relative the pass came after the read began
  assert.equal(await backgroundPage(7, 'no-form', true, readBegan), true, 'the stale read stops there');
  assert.deepEqual([row().manualRequired === true, manuals(posted)], [false, 0]);
  assert.equal(await backgroundPage(7, 'no-form', true, Date.now()), true,   // clock: relative a read begun now, after the pass
    'a read begun after the pass still hands the page over');
  assert.deepEqual([row().manualRequired === true, manuals(posted)], [true, 1]);
});
