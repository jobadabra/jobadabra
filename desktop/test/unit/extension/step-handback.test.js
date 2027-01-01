// Our own "next step" press and the form check: a check that begins before the new step is filled hands nothing back.
// Why (22 Dec 2026, A167, run 50981394878): a second "is the form ready?" judged step 2 about 50 ms after our own "Save and continue", before anything was filled there; the hand-back stopped
// every later fill, so the person's kept step-2 answers never came back. The order is forced: judge presses the step -> the new step is not filled yet -> another check asks.
// A fictional chrome, page and app; no browser, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';

const SESSION = 'st12345678', tab = {id: 9, windowId: 3, url: `https://jobs.example.test/steps#jobpilotto-fill=${SESSION}`};
const STEP = {url: 'https://jobs.example.test/steps', title: 'Apply', headings: [], controls: [], buttons: ['Save and continue'], texts: [], frames: [], seal: 's1'};
const pick = (store, keys) => Object.fromEntries([].concat(keys).filter(name => name in store).map(name => [name, store[name]]));
const turns = async (n = 50) => { for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve)); };
let local = {}, session = {}, page = {};
const chromeFake = {
  runtime: {getManifest: () => ({version: 'test'})},
  storage: {local: {get: async keys => pick(local, keys), set: async value => { Object.assign(local, structuredClone(value)); }},
    session: {get: async keys => pick(session, keys), set: async value => { Object.assign(session, value); }, remove: async () => {}}},
  tabs: {get: async id => (id === 9 ? tab : null), sendMessage: async () => {}},
  windows: {update: async () => ({})},
  scripting: {executeScript: async ({func}) => [{result: String(func).includes('jobpilottoFill') ? false : func?.name === 'pressInPage' ? (page.presses++, {pressed: true}) : {...structuredClone(STEP), texts: [`step ${page.step}`], requiredComplete: false, safe: false}, documentId: 'd', frameId: 0}]},
};
const MIDDLE = {answer: 'ready', step: 'middle', nextControl: 'Save and continue', confidence: 1, botCheck: false, background: {proof: 'p1', signature: 'a'}};
const UNSURE = {answer: 'unsure', step: 'final', confidence: 0.9, botCheck: false, background: {proof: 'p2', signature: 'b'}};

async function install(t, mode) {
  local = {backgroundOwner: 'o1', workerUrl: 'http://127.0.0.1:47111', token: 'fictional',
    backgroundApplySessions: {[SESSION]: {session: SESSION, mode, tab: 9, window: 3, url: tab.url, manualRequired: false}}};
  session = {'session:9': SESSION}; page = {step: 1, presses: 0, judged: 0, told: [], second: UNSURE};
  const had = [globalThis.chrome, globalThis.__jobPilottoBackgroundSessions];
  globalThis.chrome = chromeFake; t.after(() => { [globalThis.chrome] = had; });
  const json = body => ({ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body)});
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (String(url).includes('/extension/account-judge')) return json(page.judged++ === 0 ? MIDDLE : page.second);
    if (String(url).includes('/extension/background-apply')) { page.told.push(body); return json(body.action !== 'ready' ? {ok: true} : page.step === 1 ? {ok: true, continue: true} : {ok: true, manual: true, reason: 'incomplete_or_uncertain'}); }
    return json({ok: true});
  });
  const ready = await import('../../../../extension/form-ready.js?step-handback'), background = await import('../../../../extension/background-apply.js?step-handback');
  const reads = [];   // the new step's read, held until the test ends it: its fill has not happened
  ready.useNextStepRead(() => new Promise(end => reads.push(end)));
  ready.forgetJudged(9);
  ready.stepFilled(9);   // the window is module state keyed by the tab: an earlier test's open one must not carry over
  return {ready, background, reads, row: () => local.backgroundApplySessions[SESSION]};
}
const PANEL = {total: 4, left: 0};   // the panel's report of the step just left

for (const mode of ['fill', 'auto']) {
  test(`${mode}: a form check begun before the new step is filled hands nothing back, and the step's own fill is judged`, async t => {
    const {ready, reads, row} = await install(t, mode);
    await ready.formNext(tab, 0);
    assert.equal(page.presses, 1, 'the step is pressed');
    page.step = 2;
    await ready.formReady(tab, 0, PANEL); await turns();
    assert.deepEqual([page.judged, page.told.filter(each => each.action === 'manual'), row().manualRequired], [1, [], false], 'no second judge, nothing handed back');
    ready.stepFilled(9);   // the new step's fill ended (fill-flow-steps.js), which asks for its own verdict
    await ready.formNext(tab, 0);
    assert.equal(page.judged, 2);
    assert.equal(row().manualRequired, true, 'a real verdict on the filled step still hands back');
    reads[0]?.();
  });

  test(`${mode}: a step read that filled nothing frees the check again`, async t => {
    const {ready, reads} = await install(t, mode);
    await ready.formNext(tab, 0);
    page.step = 2;
    reads[0](); await turns();
    await ready.formReady(tab, 0, PANEL); await turns();
    assert.equal(page.judged, 2);
  });

  test(`${mode}: the window ends when the step's read throws (as when the tab moved or closed, it settles)`, async t => {
    const {ready} = await install(t, mode);
    ready.useNextStepRead(() => Promise.reject(new Error('the fill threw')));
    await ready.formNext(tab, 0); page.step = 2; await turns();
    assert.equal(page.presses, 1);
    await ready.formReady(tab, 0, PANEL);
    assert.equal(page.judged, 2);
  });

  test(`${mode}: the window ends by its cap when the step's read never settles`, async t => {
    const {ready} = await install(t, mode), usual = ready.timing.stepMaxMs;
    t.after(() => { ready.timing.stepMaxMs = usual; });
    ready.timing.stepMaxMs = 0;   // already over at the press: no clock of ours is waited on
    ready.useNextStepRead(() => new Promise(() => {}));
    await ready.formNext(tab, 0); page.step = 2;
    assert.equal(page.presses, 1);
    await ready.formReady(tab, 0, PANEL);
    assert.equal(page.judged, 2, 'a read that never settles frees the check after the cap');
  });

  test(`${mode}: while the window is open nothing can be sent`, async t => {
    const {ready, reads} = await install(t, mode);
    await ready.formNext(tab, 0);
    assert.equal(page.presses, 1);
    page.step = 2; page.second = {answer: 'ready', step: 'final', submitControl: 'Submit', confidence: 1, botCheck: false, background: {proof: 'p3', signature: 'c'}};
    const before = page.told.length;
    await ready.formReady(tab, 0, PANEL); await ready.formNext(tab, 0, 'panel'); await globalThis.__jobPilottoBackgroundSessions?.goOn(SESSION); await turns();
    assert.deepEqual([page.judged, page.told.slice(before).filter(each => each.action === 'ready'), page.presses], [1, [], 1], 'no verdict, so no Submit permit is asked and nothing is pressed');
    reads[0]();
  });

  test(`${mode}: a site's check or a sign-in between two steps still hands the job over`, async t => {
    for (const reason of ['captcha_runtime', 'sign_in_required']) {
      const {ready, background, reads, row} = await install(t, mode);
      await ready.formNext(tab, 0);
      await background.backgroundChallenge(9, reason);
      assert.deepEqual([row().manualRequired, row().manualReason], [true, reason]);
      reads[0]?.();
    }
  });

  test(`${mode}: the person's Stop between two steps still stops the pressing`, async t => {
    const {ready, reads} = await install(t, mode), stop = await import('../../../../extension/stop-state.js'), was = stop.isStopped();
    await ready.formNext(tab, 0);
    stop.markStopped(1);   // clock: relative the Stop stamp is only compared with zero
    t.after(() => { if (!was) stop.restart(); });
    page.step = 2; page.second = MIDDLE; reads[0](); await turns();
    await ready.formNext(tab, 0);
    assert.equal(page.presses, 1);
  });
}

// Why (1 Jan 2027): the app frees the press the page refused, and only that one, so the hand-over has to name it.
test('a hand-over naming a missing field says which press it was about', async t => {
  const {background} = await install(t, 'fill');
  await background.backgroundChallenge(9, 'submission_outcome_unknown', 'form', 0, false, 0, ['Notice period'], 4321);
  const told = page.told.find(body => body.action === 'manual');
  assert.deepEqual([told.missing, told.press], [['Notice period'], 4321]);
});
