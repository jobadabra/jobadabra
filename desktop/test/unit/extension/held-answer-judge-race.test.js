// The person's answer on a held form while an earlier page judgment is still running (19 Dec 2026, found by session sa on the Apply journey): writing the answer makes the page report
// itself, so a judge starts before the app has taken the form back; its verdict has no proof, and it handed the answered form to the person again (judgment_unavailable).
// The order is forced: judge starts -> the app resumes the form -> goOn is called -> the first judge answers. extension/background-apply.js goOnAfterAnswer, form-ready.js formAfterAnswer.
// A fictional chrome, page and app; no browser, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';

const SESSION = 'hp12345678', tab = {id: 7, windowId: 3, url: `https://jobs.example.test/a#jobpilotto-fill=${SESSION}`};
const PAGE = {url: 'https://jobs.example.test/a', title: 'Apply', headings: [], controls: [], buttons: ['Submit'], texts: [], frames: [], seal: 's1', requiredComplete: true, factsOnly: true, safe: true, snapshot: {}};
const pick = (store, keys) => Object.fromEntries([].concat(keys).filter(name => name in store).map(name => [name, store[name]]));
const turns = async (ready, n = 200) => { for (let i = 0; i < n && !ready(); i++) await new Promise(resolve => setImmediate(resolve)); };

let local = {}, session = {};   // one chrome for the file: the extension's session owner keeps the one it first met
globalThis.chrome = {
  runtime: {getManifest: () => ({version: 'test'})},
  storage: {local: {get: async keys => pick(local, keys), set: async value => { Object.assign(local, structuredClone(value)); }},
    session: {get: async keys => pick(session, keys), set: async value => { Object.assign(session, value); }, remove: async () => {}}},
  tabs: {get: async id => (id === 7 ? tab : null)},
  windows: {update: async () => ({})},
  scripting: {executeScript: async () => [{result: structuredClone(PAGE), documentId: 'doc-1', frameId: 0}]},
};

function install(t, {mode, answers}) {
  local = {backgroundOwner: 'o1', workerUrl: 'http://127.0.0.1:47111', token: 'fictional',
    backgroundApplySessions: {[SESSION]: {session: SESSION, mode, tab: 7, window: 3, url: tab.url, manualRequired: true, manualReason: 'incomplete_or_uncertain'}}};
  session = {'session:7': SESSION, 'armed:7': true};
  const judges = [], told = [];
  const json = body => ({ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body)});
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (String(url).includes('/extension/account-judge')) return new Promise(resolve => { const n = judges.length; judges.push({answer: () => resolve(json(answers[n]))}); if (n > 0) judges[n].answer(); });
    if (String(url).includes('/extension/background-apply')) { told.push(body); return json(body.action === 'ready' ? {ok: true, review: true} : {ok: true}); }
    return json({ok: true});
  });
  return {judges, told, row: () => local.backgroundApplySessions[SESSION]};
}
const ready = proof => ({answer: 'ready', step: 'final', submitControl: 'Submit', confidence: 1, botCheck: false, background: proof ? {proof, signature: 'x'} : null});

for (const mode of ['fill', 'auto']) {
  test(`${mode}: a judge started before the app took the form back never hands the answered form over; a fresh one is asked`, async t => {
    const page = install(t, {mode, answers: [ready(''), ready('p2')]});
    const {formNext, forgetJudged} = await import('../../../../extension/form-ready.js');
    await import('../../../../extension/background-apply.js');
    forgetJudged(7);
    const first = formNext(tab, 0);
    await turns(() => page.judges.length === 1);
    assert.equal(page.judges.length, 1, 'the first judge is running');
    const going = globalThis.__jobPilottoBackgroundSessions.goOn(SESSION);
    await turns(() => false, 20);   // goOn has gone as far as it can
    page.judges[0].answer();
    await first;
    assert.equal(await going, true);
    assert.equal(page.judges.length, 2, 'a fresh judge was asked after the app took the form back');
    assert.deepEqual(page.told.map(each => [each.action, each.proof || each.reason]), [['ready', 'p2']], 'only the fresh verdict reaches the app; nothing is handed over');
    assert.equal(page.row().manualRequired, false);
  });

  test(`${mode}: when the fresh judge gives no answer, goOn says so and the question can be answered again`, async t => {
    const page = install(t, {mode, answers: [ready(''), {error: 'no AI'}]});
    const {formNext, forgetJudged} = await import('../../../../extension/form-ready.js');
    await import('../../../../extension/background-apply.js');
    forgetJudged(7);
    const first = formNext(tab, 0);
    await turns(() => page.judges.length === 1);
    const going = globalThis.__jobPilottoBackgroundSessions.goOn(SESSION);
    await turns(() => false, 20);
    page.judges[0].answer();
    await first;
    assert.equal(await going, false);
    assert.equal(page.judges.length, 2, 'the fresh judge was asked');
    assert.deepEqual([page.row().manualRequired, page.row().manualReason], [true, 'incomplete_or_uncertain'], 'held as the question it was, so the person can answer again');
    assert.deepEqual(page.told, []);
  });
}
