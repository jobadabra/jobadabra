// Our own "next step" press and the form check, as one journey (registered by journeys.test.js, last): until the new step is filled, the panel's report asks no judge.
// Why (22 Dec 2026, A167, run 50981394878): a second check judged step 2 before anything was filled there and handed the job back, so the person's kept answers never came back.
// The hand-back itself, a site's check, a sign-in and Stop are forced in unit/extension/step-handback.test.js. A fictional chrome, page and app; no browser, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';

test('scenario: after our own next-step press the form is not judged again until that step is filled', async t => {
  const tab = {id: 8421, windowId: 3, url: 'https://jobs.example.test/two-steps'}, had = globalThis.chrome;
  let judged = 0, step = 1;
  const area = () => ({get: async () => ({}), set: async () => {}, remove: async () => {}});
  globalThis.chrome = {runtime: {getManifest: () => ({version: 'test'})}, storage: {local: {...area(), get: async () => ({workerUrl: 'http://127.0.0.1:47111', token: 'fictional'})}, session: area()}, tabs: {get: async () => tab, sendMessage: async () => {}},
    scripting: {executeScript: async ({func}) => [{result: String(func).includes('jobpilottoFill') ? false : func?.name === 'pressInPage' ? {pressed: true} : {controls: [], buttons: ['Save and continue'], texts: [`step ${step}`], frames: []}}]}};
  t.after(() => { globalThis.chrome = had; });
  t.mock.method(globalThis, 'fetch', async url => {
    const body = String(url).includes('/extension/account-judge') ? (judged++, {answer: 'ready', step: 'middle', nextControl: 'Save and continue'}) : {ok: true};
    return {ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body)};
  });
  const ready = await import('../../extension/form-ready.js?two-steps'), reads = [];
  ready.useNextStepRead(() => new Promise(end => reads.push(end)));
  const stop = await import('../../extension/stop-state.js'), wasStopped = stop.isStopped();
  stop.restart();   // an earlier journey may have left the extension stopped (module state): the press is the person's run
  t.after(() => { if (wasStopped) stop.markStopped(1); });   // clock: relative the Stop stamp is only compared with zero
  await ready.formNext(tab, 0);
  assert.equal(reads.length, 1, 'our own press of the step');
  step = 2;
  await ready.formReady(tab, 0, {total: 4, left: 0});   // the panel's report of the step just left
  assert.equal(judged, 1, 'the new step is not judged before it is filled');
  ready.stepFilled(tab.id);
  await ready.formNext(tab, 0);
  assert.equal(judged, 2);
  reads.forEach(end => end());
});
