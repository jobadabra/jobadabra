// Guard: one application is sent once, whichever browser sends it: the hidden browser and the person's Chrome never both hold a live form of one job (the real store, controller and handlers; a made-up job).
// A34, 21 Dec 2026: Apply in Chrome on a job the hidden browser was filling left the hidden run its Submit permit, and "Open in my browser" opened a tab while the form was being sent.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {applyOne} from '../../../lib/apply.js';
import {registerSessionHandlers} from '../../../lib/session-handlers.js';
import {moveOut} from '../../../lib/one-live-form.js';
import * as realTerminals from '../../../lib/terminals.js';

const url = 'https://jobs.example.test/captain', NOW = Date.parse('2026-12-20T12:00:00Z');
const PROOF = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p1'};
const AUTO = {mode: 'auto', chosenAt: '2026-12-20T10:00:00Z', autoConfirmedAt: '2026-12-20T10:00:01Z', answers: 'facts', auto: {waitMin: 0}};

async function live({socket = '', failing = () => false} = {}) {
  const app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [];
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { if (failing()) throw new Error('database is locked'); sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(row => !args.kind || row.kind === args.kind);
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    if (entity === 'matches') return null;
    throw new Error(`unexpected ${entity}.${method}`);
  };
  let id = 0;
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => `u${++id}`});
  await store.queue(url, 'hidden01', 'auto', AUTO);
  await store.claim(url, 'hidden01', 'o1');
  const records = new Map([['hidden01', {id: 'hidden01', kind: 'form', url, outcome: '', background: {mode: 'auto', state: 'filling'}}]]);
  const terminals = {list: () => [...records.values()], byUrl: u => [...records.values()].filter(r => r.url === u).pop() || null, record: key => records.get(key) || null, report: () => {}, remove: key => records.delete(key),
    startForm: item => [...records.values()].find(r => r.url === item.url && r.kind === 'form' && !r.outcome) || (records.set(item.id, {...item, kind: 'form', outcome: ''}), records.get(item.id))};
  const controller = createBackgroundApplyController({}, {store, uuid: () => 'x', config: () => AUTO, terminals, started: NOW - 1000, stop: () => false, browser: {ready: () => true, start: async () => ({owner: 'o1'}), closeSession: async () => true, pageSocket: async () => socket},
    reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: () => {}, log: () => {}});
  return {store, terminals, controller, events, records};
}

const chromeApply = (w, opened, out = {read: async () => null}) => applyOne({}, url, {title: 'Captain'}, {open: (...args) => { opened.push(args); return {on() {}, unref() {}}; }, term: w.terminals, run: async () => '', id: () => 'chrome01', focus: async () => 'none', release: u => w.controller.releaseEnded(u),
  move: old => moveOut(old, {background: w.controller, ...out})});
/** The hidden browser's press, as the extension does it: only with a permit. -> 1 when the employer got the form, else 0. */
const hiddenPress = async w => ((await w.store.reserve(url, 'hidden01', 'o1', PROOF, AUTO)).submit ? 1 : 0);

test('Apply in Chrome on a job the hidden browser is filling: the Chrome form is the only one that can be sent', async () => {
  const w = await live(), opened = [];
  await w.store.ready(url, 'hidden01', 'o1', PROOF);
  const result = await chromeApply(w, opened);
  assert.equal(result.ok, true);
  const sentByHidden = await hiddenPress(w), sentByPerson = opened.length;   // the person presses Submit in the tab that opened
  assert.equal(sentByHidden + sentByPerson, 1, 'the employer gets it once');
});

test('Apply in Chrome while the hidden browser is sending the form opens no tab', async () => {
  const w = await live(), opened = [];
  await w.store.ready(url, 'hidden01', 'o1', PROOF);
  const sentByHidden = await hiddenPress(w);
  const result = await chromeApply(w, opened);
  assert.equal(sentByHidden + opened.length, 1, 'the employer gets it once');
  assert.equal(result.ok, false);
  assert.equal((await w.store.read(url)).state, 'submitting', 'the send keeps waiting for its receipt');
});

test('Apply in Chrome carries what the hidden form held, so the Chrome form goes on from there', async () => {
  const w = await live({socket: 'ws://held-page'}), opened = [], kept = [];
  const snapshot = {fields: [{name: 'city', label: 'City', type: 'text', value: 'Fictional Town'}]};
  const result = await chromeApply(w, opened, {read: async address => { assert.equal(address, 'ws://held-page'); return {url: `${url}/step-2`, snapshot}; }, keep: (handoff, job) => { kept.push({page: handoff.url, job, answers: JSON.stringify(handoff.night.answers)}); return true; }});
  assert.equal(result.ok, true);
  assert.equal(result.session.id, 'chrome01', 'the Chrome form is a session of its own');
  assert.deepEqual([kept.length, kept[0].page, kept[0].job], [1, `${url}/step-2`, url]);
  assert.match(kept[0].answers, /Fictional Town/);
});

test('a hand-over that could not be saved opens no tab and leaves the hidden form running', async () => {
  let locked = false;
  const w = await live({failing: () => locked}), opened = [];
  locked = true;
  const result = await chromeApply(w, opened);
  locked = false;
  assert.deepEqual([result.ok, opened.length, (await w.store.read(url)).state], [false, 0, 'preflight']);
});

test('a form held by the browser of an earlier app run is still the person\'s to open in Chrome', async () => {
  const w = await live(), opened = [];
  const other = await w.store.handoff(url, 'hidden01', 'o2', 'opened_in_browser');
  assert.equal(other.reason, 'opened_in_browser');
  w.records.get('hidden01').background = {mode: 'auto', state: 'needs_user_handoff', manualOverride: true};
  assert.equal((await chromeApply(w, opened)).ok, true);
  assert.equal(opened.length, 1);
});

/** The session handlers over a form being sent, with the list's own state `shown` (it may lag the store). */
async function sending(shown = 'submitting') {
  const w = await live(), handlers = new Map(), opened = [], writes = [];
  await w.store.ready(url, 'hidden01', 'o1', PROOF);
  assert.equal(await hiddenPress(w), 1);
  realTerminals._reset();
  realTerminals.startForm({id: 'hidden01', url});
  realTerminals.record('hidden01').background = {mode: 'auto', state: shown};
  const write = name => async () => { writes.push(name); return {ok: true}; };
  registerSessionHandlers({ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, appLog() {}, storage: {}, extensionGate: () => null, review: {queueClose: () => writes.push('close')}, keepHandoff: () => true, background: () => w.controller,
    getWindow: () => null, nativeImage: {createFromPath: () => ({})}, here: '.', dialog: {showMessageBox: async () => ({response: 0})}, pipeline: {unapply: write('unapply'), setStatus: write('dismiss')},
    apply: {applyOne: async (_s, to) => { opened.push(to); return {ok: true, session: realTerminals.startForm({id: 'chrome01', url: to})}; }}});
  return {w, opened, writes, act: (name, ...args) => handlers.get(name)({}, 'hidden01', ...args).catch(error => ({ok: false, error: error.message}))};
}

test('no button takes a form away while it is being sent, also when the list does not know it yet', async () => {
  for (const shown of ['submitting', 'waiting_to_submit']) for (const [button, ...args] of [['sessionRestart'], ['sessionReopen', false], ['sessionSkip'], ['sessionCancel'], ['sessionRemove']]) {
    const r = await sending(shown);
    try {
      const result = await r.act(button, ...args), what = `${button}, shown as ${shown}`;
      assert.deepEqual([r.opened, r.writes, (await r.w.store.read(url)).state], [[], [], 'submitting'], what);
      assert.ok(realTerminals.get('hidden01'), `${what}: the row stays`);
      if (!result?.skipped) { assert.equal(result.ok, false, what); assert.match(result.error, /being sent right now/, what); }
    } finally { realTerminals._reset(); }
  }
});

test('Stop and Fill it again leave a form alone while it is being sent', async () => {
  const w = await live();
  await w.store.ready(url, 'hidden01', 'o1', PROOF);
  assert.equal(await hiddenPress(w), 1);
  assert.equal(await w.controller.stopOne('hidden01'), null);
  assert.equal(await w.controller.endHandoff('hidden01'), null);
  assert.equal((await w.store.read(url)).state, 'submitting');
});

const inChrome = {session: 'chrome01', press: NOW};
test('the person pressed Submit in Chrome, then the hidden run asks for its permit: no second send, and the app asks whether it went through', async () => {
  const w = await live();
  await w.store.ready(url, 'hidden01', 'o1', PROOF);
  const [, sentByHidden] = await Promise.all([w.store.pressedInChrome(url, inChrome), hiddenPress(w)]);   // the permit is asked at the same moment, after the press
  assert.equal(1 + sentByHidden, 1, 'the employer gets it once');
  assert.equal((await w.store.read(url)).reason, 'submission_outcome_unknown');
});

test('a press in Chrome keeps the application off our servers too', async () => {
  const w = await live();
  await w.store.ready(url, 'hidden01', 'o1', PROOF);
  await w.store.pressedInChrome(url, inChrome);
  assert.equal(await w.store.sendToCloud(url, 'hidden01'), null);
});

test('a press the page refused leaves nothing behind: the form is filled again and may be sent once', async () => {
  const w = await live();
  await w.store.ready(url, 'hidden01', 'o1', PROOF);
  await w.store.pressedInChrome(url, inChrome);
  await w.store.pressedInChrome(url, {...inChrome, press: NOW + 40});   // the button's click and the form's submit event of one press
  await w.store.pressRefused(url, inChrome);
  assert.equal(await hiddenPress(w), 1);
});

test('a refused press never settles an earlier one whose outcome nobody knows, nor another tab\'s', async () => {
  for (const earlier of [{...inChrome, press: NOW - 600000}, {session: 'chrome02', press: NOW}]) {
    const w = await live();
    await w.store.ready(url, 'hidden01', 'o1', PROOF);
    await w.store.pressedInChrome(url, earlier);
    await w.store.pressedInChrome(url, inChrome);
    await w.store.pressRefused(url, inChrome);
    assert.equal(await hiddenPress(w), 0, JSON.stringify(earlier));
  }
});

test('Fill it again still works after a press in Chrome: the mark holds only an automatic send', async () => {
  const w = await live();
  await w.store.handoff(url, 'hidden01', 'o1', 'incomplete_or_uncertain');
  await w.store.pressedInChrome(url, inChrome);
  assert.equal((await w.store.endHandoff(url, 'hidden01')).reason, 'stopped');
});

// fa's review, 21 Dec 2026: the page sends one refusal per 3 s, so a second press 1.5 s after the first may get none. It stays open: held, and the app asks "did it go?" (the safe side, on purpose).
test('a second press more than a second after the refused one stays open: no automatic send', async () => {
  const w = await live();
  await w.store.ready(url, 'hidden01', 'o1', PROOF);
  await w.store.pressedInChrome(url, inChrome);
  await w.store.pressedInChrome(url, {...inChrome, press: NOW + 1500});
  await w.store.pressRefused(url, inChrome);
  assert.equal(await hiddenPress(w), 0);
  assert.equal((await w.store.read(url)).reason, 'submission_outcome_unknown');
});

test('a Continue on a form of several steps holds the job too, and ends in one question: "It was not sent" lets it be filled again, for the person to send', async () => {
  const w = await live();
  await w.store.ready(url, 'hidden01', 'o1', PROOF);
  await w.store.pressedInChrome(url, inChrome);   // no page sign tells a Continue from a send (extension/person-press.js), so it counts as one
  assert.equal(await hiddenPress(w), 0);
  assert.deepEqual([(await w.store.read(url)).state, (await w.store.read(url)).reason], ['needs_user_handoff', 'submission_outcome_unknown']);
  assert.equal((await w.store.notSent(url)).reason, 'not_sent', 'the person answers: it was not sent');
  assert.equal((await w.store.queue(url, 'hidden02', 'fill', {...AUTO, mode: 'fill'})).state, 'queued');
});
