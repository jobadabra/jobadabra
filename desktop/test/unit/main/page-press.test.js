// Guard: safety — the person's own Send on the page (the live view's page, or their own Chrome) is held like any press: no second Send from the app, no refill, and our site hears of it (double-send table, 1 Jan 2027).
import {createPressEvents} from '../../../lib/background-press-events.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {createPagePress} from '../../../lib/page-press.js';

const NOW = Date.parse('2027-01-01T12:00:00Z');
const URL = 'https://jobs.example.test/press', SESSION = 's-press', OWNER = 'hidden-browser';
const judged = {answer: 'ready', step: 'final', submitControl: 'Send application', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p1'};
/** A Fill run at Ready, its store calls in memory, and a Send lock that only notes what it is told. */
async function ready({add = null, mode = 'fill', onAsk = null} = {}) {
  const sections = new Map(), events = [], told = [];
  const call = async (_s, entity, method, args) => {
    if (entity === 'applications' && method === 'get' && slow.next) { const wait = slow.next; slow.next = null; await wait; }
    if (entity === 'applications' && method === 'get') return args.url === URL ? {id: 'job', url: URL, stage: 'Kit ready'} : null;
    if (method === 'section') return args.name.endsWith('Application kit') ? '```json\n{"eligible":true,"answers":[]}\n```' : sections.get(`${args.app_id}:${args.name}`) || '';
    if (method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(e => !args.kind || e.kind === args.kind);
    if (entity === 'events' && method === 'add') { if (add) await add(args); events.push(args); return args; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const note = name => (...given) => { told.push([name, ...given.slice(1)]); };
  const sendOwner = {ask: async () => { onAsk?.(made); return {ok: true, attempt: ''}; }, tell() {}, hold() {}, give() {}, lateConfirmed() {}, saved() {}, renew() {}, saidNo: note('saidNo'), chromePressed: note('pressed'), chromeEnded: note('ended')};
  let n = 0, made = null;
  const slow = {next: null};
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => `attempt-${++n}`, sendOwner});
  made = store;
  await store.queue(URL, SESSION, mode, {mode, chosenAt: '2027-01-01T11:00:00Z', autoConfirmedAt: '2027-01-01T11:00:00Z'});
  await store.claim(URL, SESSION, OWNER);
  assert.equal((await store.ready(URL, SESSION, OWNER, judged)).state, mode === 'fill' ? 'ready_for_review' : 'waiting_to_submit');
  return {store, events, told, slow};
}
const chrome = {session: SESSION, press: NOW};
async function appSend(store) {
  let pressed = 0;
  const result = await store.personPress(URL, SESSION, async () => { pressed += 1; return {ok: true}; });
  return {pressed, result, state: await store.read(URL)};
}

test('O2: a Send on the page that is confirmed is told to our site', async () => {
  const {store, told} = await ready();
  await store.humanReceipt(URL, SESSION, OWNER, NOW);
  assert.deepEqual(told.map(([name]) => name), ['pressed', 'ended']);
});

test('O2: a Send on the page with no confirmation is told to our site; one the extension says never left is not', async () => {
  const {store, told} = await ready();
  await store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown');
  assert.deepEqual(told.map(([name]) => name), ['pressed']);
  const other = await ready();
  await other.store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown', undefined, '', 'unsent', NOW);
  assert.deepEqual(other.told, []);
});

test('O4: the app\'s Send after a press on the page or in Chrome presses nothing and asks "did it go?"', async () => {
  const {store} = await ready();
  await store.pressedInChrome(URL, chrome);
  const {pressed, state} = await appSend(store);
  assert.deepEqual([pressed, state.state, state.reason], [0, 'needs_user_handoff', 'submission_outcome_unknown']);
});

test('O4: their "No" opens the app\'s Send again, and a page that refused the press never closed it', async () => {
  const {store} = await ready();
  await store.pressedInChrome(URL, chrome);
  await appSend(store);
  await store.notSent(URL);
  await store.queue(URL, 's-again', 'fill', {mode: 'fill', chosenAt: '2027-01-01T11:30:00Z'});
  await store.claim(URL, 's-again', OWNER);
  await store.ready(URL, 's-again', OWNER, judged);
  let pressed = 0;
  await store.personPress(URL, 's-again', async () => { pressed += 1; return {ok: true}; });
  assert.equal(pressed, 1);
  const refused = await ready();
  await refused.store.pressedInChrome(URL, chrome);
  await refused.store.pressRefused(URL, chrome);
  assert.equal((await appSend(refused.store)).pressed, 1);
});

test('O3: a press noted on the page is not refilled after a quit', async () => {
  const {store} = await ready();
  await store.pressedInChrome(URL, chrome);
  const after = await store.interrupted(URL, SESSION, {quit: true});
  assert.deepEqual([after?.state, after?.reason], ['needs_user_handoff', 'submission_outcome_unknown']);
});

test('O5: our site hears of a press in Chrome also when the app quits while the press is being saved', async () => {
  const {store, told} = await ready({add: () => new Promise(() => {})});
  store.pressedInChrome(URL, chrome);   // never settles: the quit
  await new Promise(done => setTimeout(done, 20));
  assert.deepEqual(told.map(([name]) => name), ['pressed']);
});

test('the live view\'s click on the named button reaches the store as their press; a click elsewhere does not', async () => {
  const marked = [], cdp = on => ({send: async () => ({result: {value: on}})});
  const note = createPagePress({item: () => ({url: URL}), now: () => NOW, log() {},
    background: () => ({submitControl: async () => 'Send application', personPress: async (...given) => { marked.push(given); }})});
  const click = {t: 'mouse', type: 'mousePressed', button: 'left', x: 1, y: 1};
  await note(SESSION, cdp(false), click);
  await note(SESSION, cdp(true), click);
  assert.deepEqual(marked, [['submit-pressed', URL, {session: SESSION, press: NOW, view: true}]]);
});

test('a refusal dated a moment before or after the view\'s stamp frees the app\'s Send', async () => {
  for (const off of [-300, 300]) {
    const {store} = await ready();
    await store.pressedInChrome(URL, {...chrome, view: true});
    await store.pressRefused(URL, {session: SESSION, press: NOW + off});
    assert.equal((await appSend(store)).pressed, 1, String(off));
  }
});

// Why (1 Jan 2027, Coordinator's read): a refusal that named the field left the press open, on our site or in the store, so the corrected form could not be sent.
for (const order of ['before the hand-over', 'after the hand-over', 'never']) {
  test(`a refusal naming a field, the extension's "refused" ${order}: the corrected form's Send goes exactly once`, async () => {
    const {store, told} = await ready();
    const refused = () => store.pressRefused(URL, chrome);
    await store.pressedInChrome(URL, {...chrome, view: true});
    if (order === 'before the hand-over') await refused();
    await store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown', undefined, '', 'form', 0, ['Notice period'], NOW);
    if (order === 'after the hand-over') await refused();
    const names = told.map(([name]) => name);
    assert.ok(names.lastIndexOf('ended') > names.lastIndexOf('pressed'), `our site is left with an open press: ${names}`);
    assert.ok(!(await store.read(URL)).personPressAt);
    await store.resume(URL, SESSION, OWNER);
    await store.ready(URL, SESSION, OWNER, judged);
    assert.equal((await appSend(store)).pressed, 1);
    assert.equal((await appSend(store)).pressed, 0);
  });
}

test('a named refusal of this form settles no other press: one in their own Chrome still holds the Send', async () => {
  const {store} = await ready();
  await store.pressedInChrome(URL, {session: 'their-chrome', press: NOW - 60000});
  await store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown', undefined, '', 'form', 0, ['Notice period'], NOW);
  await store.resume(URL, SESSION, OWNER);
  await store.ready(URL, SESSION, OWNER, judged);
  assert.equal((await appSend(store)).pressed, 0);
});

// Why (1 Jan 2027, Server applying's read): the click is noted without waiting, and an automatic press already past its check went out beside it.
test('a click while Full automation is getting its permit: the app does not press too', async () => {
  let clicked = null;
  const r = await ready({mode: 'auto', onAsk: store => { clicked = store.pressedInChrome(URL, {...chrome, view: true}); }});
  const permit = await r.store.reserve(URL, SESSION, OWNER, judged, {auto: {waitMin: 0}});
  await clicked;
  assert.deepEqual([!!clicked, permit.submit, permit.reason], [true, false, 'submission_outcome_unknown']);
});

test('a click while the app\'s own Send is asking our site: the app does not press too', async () => {
  let clicked = null;
  const r = await ready({onAsk: store => { clicked = store.pressedInChrome(URL, {...chrome, view: true}); }});
  const {pressed} = await appSend(r.store);
  await clicked;
  assert.equal(pressed, 0);
});

test('after a click with no word, "Open in my browser" is refused as unsure and Cancel asks "did it go?"', async () => {
  const {store} = await ready();
  await store.pressedInChrome(URL, {...chrome, view: true});
  assert.deepEqual(await store.handoff(URL, SESSION, OWNER, 'opened_in_browser'), {ok: false, why: 'unsure'});
  const after = await store.handoff(URL, SESSION, OWNER, 'cancelled');
  assert.equal(after.reason, 'submission_outcome_unknown');
});

test('a Full automation item waiting to send has its button named for the view, and never for the app\'s Send', async () => {
  const seen = [], note = createPagePress({item: () => ({url: URL}), log() {}, now: () => NOW,
    background: () => ({submitControl: async (...given) => { seen.push(given); return ''; }, personPress: async () => {}})});
  await note(SESSION, {send: async () => ({result: {value: true}})}, {t: 'key', key: 'Enter'});
  assert.deepEqual(seen, [[SESSION, null, {seen: true}]]);
});

// Why (1 Jan 2027, Server applying's re-read; A34: a sent form may come back empty): a refusal of a later press freed the earlier one, which may have sent it.
for (const [how, refuse] of [['a field named', store => store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown', undefined, '', 'form', 0, ['Notice period'], NOW)],
  ['the extension\'s "refused"', store => store.pressRefused(URL, chrome)],
  ['both, "refused" first', async store => { await store.pressRefused(URL, chrome); await store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown', undefined, '', 'form', 0, ['Notice period'], NOW); }]]) {
  test(`a later press refused (${how}) frees only itself: the earlier one still holds, here and at our site`, async () => {
    const {store, told} = await ready();
    await store.pressedInChrome(URL, {session: SESSION, press: NOW - 60000, view: true});
    await store.pressedInChrome(URL, {...chrome, view: true});
    await refuse(store);
    assert.deepEqual(told.filter(([name]) => name === 'ended'), [], 'our site is not told "not sent"');
    const state = await store.read(URL);
    assert.equal(state.personPressAt, NOW - 60000);
    if (state.state !== 'ready_for_review') { await store.resume(URL, SESSION, OWNER); await store.ready(URL, SESSION, OWNER, judged); }
    assert.equal((await appSend(store)).pressed, 0);
  });
}

test('a click still being written when a Send starts holds that Send', async () => {
  for (const mode of ['fill', 'auto']) {
    const {store, slow} = await ready({mode});
    let release;
    slow.next = new Promise(done => { release = done; });
    const clicked = store.pressedInChrome(URL, {...chrome, view: true});
    if (mode === 'auto') assert.equal((await store.reserve(URL, SESSION, OWNER, judged, {auto: {waitMin: 0}})).submit, false);
    else assert.equal((await appSend(store)).pressed, 0);
    release();
    await clicked;
  }
});

// Why (1 Jan 2027): the refused press may be one nobody noted (Enter in a field). An earlier click may have sent the application, so it stays.
for (const [what, which] of [['a press nobody noted', NOW], ['a hand-over that names no press', 0]]) {
  test(`a named refusal of ${what} frees no earlier click`, async () => {
    const {store, told} = await ready();
    await store.pressedInChrome(URL, {session: SESSION, press: NOW - 60000, view: true});
    await store.handoff(URL, SESSION, OWNER, 'submission_outcome_unknown', undefined, '', 'form', 0, ['Notice period'], which);
    assert.deepEqual(told.filter(([name]) => name === 'ended'), []);
    await store.resume(URL, SESSION, OWNER);
    await store.ready(URL, SESSION, OWNER, judged);
    assert.equal((await appSend(store)).pressed, 0);
  });
}

// Why (1 Jan 2027): the run's mark was the run's own presses only, so refusing one in their own Chrome forgot another still open there, and a quit no longer asked.
test('one of two presses in their own Chrome refused: a quit still asks "did it go?"', async () => {
  const {store} = await ready();
  await store.pressedInChrome(URL, {session: 'their-chrome', press: NOW - 60000});
  await store.pressedInChrome(URL, {session: 'their-chrome', press: NOW});
  await store.pressRefused(URL, {session: 'their-chrome', press: NOW});
  const after = await store.interrupted(URL, SESSION, {quit: true});
  assert.deepEqual([after?.state, after?.reason], ['needs_user_handoff', 'submission_outcome_unknown']);
});

// Why (1 Jan 2027, the review of #5586): a newer press is told to the site at once and written after; a refusal of the older one must not say "not sent" over it.
test('a refusal does not tell our site "not sent" while a newer press is still being written', async () => {
  const events = [], told = [];
  let during = null;
  const ask = async (_, method, args) => {
    if (method === 'add') return args.changes.press === NOW ? new Promise(() => {}) : events.push(args);
    during?.(); during = null;
    return events.filter(event => event.kind === args.kind);
  };
  const presses = createPressEvents({ask, serial: async (_, work) => work({id: 'app-1'}), realNow: () => NOW, pressLines: {chrome() {}},
    sendOwner: {chromePressed() {}, chromeEnded: (...said) => told.push(said)}, load: async () => null, save: async () => {}});
  await presses.pressedInChrome(URL, {session: 'their-chrome', press: NOW - 60000});
  during = () => presses.pressedInChrome(URL, {session: 'their-chrome', press: NOW});
  await presses.pressRefused(URL, {session: 'their-chrome', press: NOW - 60000});
  assert.deepEqual(told, []);
});
