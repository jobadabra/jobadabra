// Guard: safety — a form our server holds open sends only after the person's own press in its live view and the site's one reserved attempt; without it a held page could send an application by itself, or twice.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createHeldPress, outcomeOf} from '../../../ready-fill/held-press.mjs';
import {isPress} from '../../../ready-fill/live.mjs';
import {PRESSED_MS} from '../../../ready-fill/submit-gate.js';

const FORM = 'https://jobs.example.test/apply/1', MOUSE = {t: 'mouse', type: 'mousePressed', button: 'left', x: 1, y: 1};
const pageAt = (url, parent = null) => { const page = {on: (_name, fn) => { page.seen = fn; }, mainFrame: () => page.main, frames: () => [page.main, ...page.inner], inner: []}; page.main = {url: () => url, page: () => page, parentFrame: () => parent}; return page; };
const sendOf = (page, url = `${FORM}/submit`, frame = page.main, method = 'POST') => ({url: () => url, method: () => method, isNavigationRequest: () => true, frame: () => frame});
const answer = (status, request) => ({status: () => status, request: () => request});
const settled = () => new Promise(done => { setImmediate(done); });   // the page after the send was read
async function world(reply = async (_job, attempt) => ({ok: true, attempt})) {
  let at = 1000;
  const w = {asked: [], said: [], told: [], opened: [], page: pageAt(FORM), found: {button: true}, made: 5, wait: ms => { at += ms; }};
  w.press = createHeldPress({report: (job, step) => { w.told.push(`${job} ${step.state} ${step.reason}`.trim()); return w.reporting?.(); }, reserve: async (job, attempt) => { w.asked.push(attempt); return reply(job, attempt); }, egress: {allowOnce: (address, ms) => w.opened.push([address, ms])}, now: () => at, askMs: 50,
    look: async page => ({frame: page.main, ...w.found}), opened: async frame => frame.made ?? w.made});
  await w.press.hold('j1', w.page);
  w.view = w.press.view(w.page);
  w.view.onOpen(step => w.said.push(`${step.state} ${step.reason}`.trim()));
  w.click = (message = MOUSE) => w.view.beforePress(message);
  w.send = request => w.press.allow(request || sendOf(w.page));
  return w;
}

test('a page that sends itself is refused and never takes the attempt; so is one long after the press', async () => {
  const w = await world();
  assert.equal(await w.send(), false);
  await w.click(); w.wait(PRESSED_MS + 1);
  assert.equal(await w.send(), false);
  assert.deepEqual([w.asked, w.opened], [[], []]);
});

test('one press lets one request go, and after it the form sends nothing more: no second click, no retry, no twin request', async () => {
  const w = await world();
  await w.click();
  const first = sendOf(w.page);
  assert.deepEqual(await Promise.all([w.send(first), w.send()]), [true, false]);
  w.press.answered(answer(303, first));
  await w.click();
  assert.equal(await w.send(), false);
  await settled();
  assert.deepEqual([w.asked.length, w.opened, w.said], [1, [[FORM, 30000]], ['idle', 'asking', 'sent', 'sent answered']]);
});

test('only a press on a button of this very document counts: not a click into an answer, Enter in a field, another page in the tab, or another frame', async () => {
  const w = await world();
  w.found = {button: false};
  await w.click(); assert.equal(await w.send(), false);
  await w.click({t: 'key', key: 'Enter'}); assert.equal(await w.send(), false);
  w.found = {button: true};
  await w.click(); await w.click({t: 'mouse', type: 'mousePressed', button: 'left'}); w.found = {button: false}; await w.click(); assert.equal(await w.send(), false, 'a later press on something else ends the first');
  w.found = {button: true}; w.made = 6;
  await w.click(); assert.equal(await w.send(), false, 'another posting opened in the same tab');
  w.made = 5;
  const inner = {page: () => w.page, url: () => FORM, parentFrame: () => w.page.main, made: 9};
  w.found = {button: true, frame: inner};
  await w.click(); assert.equal(await w.send(sendOf(w.page, `${FORM}/submit`, inner)), false, 'a frame that was not there when the form was held');
  w.found = {button: true};
  await w.click(); w.page.seen(sendOf(w.page, 'https://jobs.example.test/other', w.page.main, 'GET')); assert.equal(await w.send(), false, 'the press opened another page');
  await w.click(); assert.equal(await w.send(sendOf(w.page, `${FORM}/submit`, {page: () => w.page, url: () => FORM, parentFrame: () => w.page.main})), false, 'a frame the person did not press in');
  assert.deepEqual([w.asked, w.said], [[], ['idle', 'idle not_a_button', 'idle not_a_button', 'idle not_a_button', 'idle other_page', 'idle other_page']]);
});

test('an attempt used elsewhere is final; a site that did not answer is asked again only by the next press, with the same attempt', async () => {
  const taken = await world(async () => ({ok: false, error: 'already'}));
  await taken.click(); assert.equal(await taken.send(), false);
  await taken.click(); assert.equal(await taken.send(), false);
  assert.deepEqual([taken.asked.length, taken.said.at(-1)], [1, 'refused attempt_already_reserved']);
  let mode = 'silent';
  const w = await world(async (_job, attempt) => { if (mode === 'silent') return new Promise(() => {}); if (mode === 'down') throw new Error('network'); return {ok: true, attempt}; });
  await w.click(); assert.equal(await w.send(), false, 'the page does not wait for ever');
  assert.equal(await w.send(), false, 'nor does the same press ask again');
  mode = 'down'; await w.click(); assert.equal(await w.send(), false);
  mode = 'up'; await w.click(); assert.equal(await w.send(), true);
  assert.deepEqual([w.asked.length, new Set(w.asked).size], [3, 1]);
});

test('a reservation that came too late lets nothing go', async () => {
  let w; w = await world(async (_job, attempt) => { w.wait(PRESSED_MS + 1); return {ok: true, attempt}; });
  await w.click();
  assert.deepEqual([await w.send(), w.opened], [false, []]);
});

test('never LinkedIn, never another host, never after the page refused us, also while the site is asked', async () => {
  const w = await world();
  for (const url of ['https://www.linkedin.com/apply', 'https://elsewhere.example.test/submit']) { await w.click(); assert.equal(await w.send(sendOf(w.page, url)), false, url); }
  assert.deepEqual(w.asked, []);
  assert.equal(await w.press.allow({url: () => FORM, frame: () => { throw new Error('a service worker'); }}), false);
  assert.equal(await w.send(sendOf(pageAt(FORM))), false, 'a page nobody holds');
  let go; const slow = await world((_job, attempt) => new Promise(done => { go = () => done({ok: true, attempt}); }));
  await slow.click();
  const going = slow.send();
  await new Promise(done => { setImmediate(done); });
  slow.press.answered(answer(429, sendOf(slow.page, FORM, slow.page.main, 'GET')));
  go();
  assert.deepEqual([await going, slow.said.at(-1)], [false, 'refused blocked_status']);
  await slow.click(); assert.equal(await slow.send(), false);
});

test('a background request the page makes for itself may be refused and the form still sends; a refused send ends it, also one a script makes', async () => {
  const script = page => ({...sendOf(page), isNavigationRequest: () => false});
  for (const status of [401, 403, 429]) {
    const w = await world(), send = script(w.page);
    w.press.answered(answer(status, script(w.page)));
    assert.equal(w.press.stateOf('j1').state, 'idle', String(status));
    await w.click(); assert.equal(await w.send(send), true);
    w.press.answered(answer(status, send));
    assert.equal(w.said.at(-1), 'refused blocked_status');
    await w.click(); assert.equal(await w.send(script(w.page)), false);
  }
});

test('the person hears how the send ended, also when the view opens again; only a form the employer did not accept may go again', async () => {
  assert.deepEqual([200, 303, 400, 422, 401, 429, 500].map(status => outcomeOf(status).join(' ')), ['sent answered', 'sent answered', 'idle not_taken', 'idle not_taken', 'refused blocked_status', 'refused blocked_status', 'sent no_answer']);
  const w = await world(), first = sendOf(w.page), second = sendOf(w.page), again = [];
  await w.click(); await w.send(first); w.press.answered(answer(422, first));
  await w.click(); assert.equal(await w.send(second), true, 'corrected and pressed again');
  w.press.failed(second);
  w.press.view(w.page).onOpen(step => again.push(step));
  assert.deepEqual([again.map(({state, reason, confirmed}) => [state, reason, confirmed]), new Set(w.asked).size], [[['sent', 'no_answer', false]], 1]);
  await w.click(); assert.equal(await w.send(), false);
});

test('a form in a frame sends while it is the same one, and not once the frame went to another posting', async () => {
  const w = await world(), inner = {page: () => w.page, url: () => FORM, parentFrame: () => w.page.main, made: 7};
  w.page.inner = [inner]; w.found = {button: true, frame: inner};
  await w.press.hold('j1', w.page); w.click = message => w.press.view(w.page).beforePress(message || MOUSE);
  inner.made = 8;
  await w.click(); assert.equal(await w.send(sendOf(w.page, `${FORM}/submit`, inner)), false);
  inner.made = 7;
  await w.click(); w.page.seen(sendOf(w.page, FORM, inner, 'GET')); assert.equal(await w.send(sendOf(w.page, `${FORM}/submit`, inner)), false, 'the press took the frame elsewhere');
  await w.click(); assert.equal(await w.send(sendOf(w.page, `${FORM}/submit`, inner)), true);
});

test('the page an employer answered "not accepted" with takes the form\'s place, once; another page opened after it does not', async () => {
  for (const elsewhere of [false, true]) {
    const w = await world(), first = sendOf(w.page);
    await w.click(); await w.send(first); w.press.answered(answer(422, first));
    if (elsewhere) w.page.seen(sendOf(w.page, FORM, w.page.main, 'GET'));
    w.made = 6;
    await w.click(); assert.equal(await w.send(), !elsewhere);
    assert.equal(new Set(w.asked).size, 1);
  }
});

test('only pressing counts as a press', () => {
  const mouse = {t: 'mouse', type: 'mousePressed', button: 'left'}, key = {t: 'key', key: 'Enter'};
  assert.deepEqual([mouse, key, {t: 'key', key: ' '}].map(isPress), [true, true, true]);
  assert.deepEqual([{...mouse, type: 'mouseMoved'}, {...mouse, type: 'mouseReleased'}, {...mouse, button: 'right'}, {...key, up: true}, {t: 'key', key: 'a', text: 'a'}, {t: 'paste', text: 'x'}, null].map(isPress), Array(7).fill(false));
});

test('only a held run has this way out: every other fill keeps the full net', () => {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../ready-fill'), read = name => fs.readFileSync(path.join(dir, name), 'utf8');
  assert.deepEqual(fs.readdirSync(dir).filter(name => name !== 'held-press.mjs' && /createHeldPress/.test(read(name))), ['night.mjs']);
  assert.deepEqual(fs.readdirSync(dir).filter(name => name !== 'submit-gate.js' && /gatePersonPress|personRefusal/.test(read(name))), ['held-press.mjs'], 'the gate\'s one caller for the person\'s press');
  assert.match(read('night.mjs'), /hold = false\}\) \{/, 'a run is not held unless its caller says so');
  assert.match(read('night.mjs'), /press: hold \? await personsPress\(/);
  assert.match(read('night.mjs'), /press \? await net\(context, \{allow: press\.allow, stay: true\}\) : await net\(context\)/);
});

// Why (23 Dec 2026, part 4): with the live view closed the app learns what became of a press only from the site.
test('each step of a press is reported to the site, in order, and a report that fails or hangs holds nothing back', async () => {
  const w = await world(), first = sendOf(w.page);
  await w.click(); assert.equal(await w.send(first), true);
  w.press.answered(answer(303, first));
  await new Promise(done => { setImmediate(done); });
  assert.deepEqual(w.told, ['j1 asking', 'j1 sent', 'j1 sent answered']);
  for (const reporting of [() => new Promise(() => {}), () => Promise.reject(new Error('no network'))]) {
    const slow = await world(); slow.reporting = reporting;
    await slow.click(); assert.equal(await slow.send(), true);
  }
});

test('a hold that ended is not told as a failed reservation: nothing was sent, and the site says why', async () => {
  for (const cause of ['hold_over', 'consent_withdrawn', 'server_stopped', 'not_held']) {
    const w = await world(async () => ({ok: false, error: cause}));
    await w.click(); assert.equal(await w.send(), false);
    assert.deepEqual([w.said.at(-1), w.opened], ['idle', []], cause);
  }
});

// The person's Send in the app's drawer (23 Dec 2026): one click on the page's own button, and the same gate as their press in the picture.
async function sendWorld({clicks, find = true, confirmed = false, page = {}} = {}) {
  const w = await world();
  const listeners = [];
  w.page.on = (name, fn) => listeners.push(fn); w.page.off = (name, fn) => listeners.splice(listeners.indexOf(fn), 1);
  w.post = (url = `${FORM}/api`) => { for (const fn of [...listeners]) fn(sendOf(w.page, url)); };
  w.press = createHeldPress({reserve: async (_job, attempt) => { w.asked.push(attempt); return {ok: true, attempt}; }, report: (_job, step) => { w.told.push(step); }, heardMs: 30, restMs: 1,
    opened: async frame => frame.made ?? w.made, confirm: async (_page, _frame, was) => { w.reads = [...w.reads || [], was]; return {confirmed, check: false, ...w.shows}; },
    find: async () => (find === 'check' ? {check: true} : find ? {frame: w.page.main, click: async () => clicks?.(w)} : null)});
  w.shows = page;
  await w.press.hold('j1', w.page);
  w.view = w.press.view(w.page);
  w.view.onOpen(step => w.said.push('check' in step ? `check ${step.check}` : `${step.state} ${step.reason}${step.confirmed ? ' confirmed' : ''}`.trim()));
  return w;
}

test('Send clicks once and the page\'s own request passes the gate: asking at once, one attempt, sent; a second Send does nothing', async () => {
  let sent;
  const w = await sendWorld({confirmed: true, clicks: async world => { sent = sendOf(world.page); assert.equal(await world.press.allow(sent), true); }});
  const going = w.view.onSend();
  assert.equal(w.said.at(-1), 'asking', 'said before anything is looked for');
  await going;
  w.press.answered(answer(303, sent));
  await new Promise(done => { setTimeout(done, 10); });
  assert.deepEqual([w.said.slice(2), w.asked.length], [['asking', 'sent', 'sent answered confirmed'], 1]);
  await w.view.onSend();
  assert.equal(w.asked.length, 1);
});

test('our Send and the person\'s press on the page\'s own Submit at once: one request out', async () => {
  const results = [];
  const w = await sendWorld({clicks: async world => { world.view.beforePress(MOUSE); results.push(...await Promise.all([world.press.allow(sendOf(world.page)), world.press.allow(sendOf(world.page))])); }});
  await Promise.all([w.view.onSend(), w.view.onSend(), w.view.beforePress(MOUSE)]);
  assert.deepEqual([results, w.asked.length], [[true, false], 1]);
});

test('"idle" is said only when nothing left the browser: else the person is asked, and no second Send goes', async () => {
  const none = await sendWorld({});
  await none.view.onSend();
  assert.equal(none.said.at(-1), 'idle not_pressed');
  const noButton = await sendWorld({find: false});
  await noButton.view.onSend();
  assert.equal(noButton.said.at(-1), 'idle no_submit');
  const quiet = await sendWorld({clicks: world => world.post()});
  await quiet.view.onSend();
  assert.equal(quiet.said.at(-1), 'sent no_answer', 'a request the net does not take for a submit left');
  await quiet.view.onSend();
  assert.equal(quiet.said.filter(line => line === 'asking').length, 1);
  const thanked = await sendWorld({confirmed: true, clicks: world => world.post()});
  await thanked.view.onSend();
  assert.deepEqual([thanked.said.at(-1), thanked.told.at(-1)], ['sent answered confirmed', {state: 'sent', reason: 'answered', confirmed: true}]);
});

const sendsOnce = async world => { world.sent = sendOf(world.page); assert.equal(await world.press.allow(world.sent), true); };

// Owner, 21 Dec 2026: page moved on = Sent, "Not confirmed yet"; form still open = Needs you; else "Was it sent?".
test('what the page shows after the send decides the word, and only a page that names what it needs lets the person press again', async () => {
  for (const [page, said, again] of [[{after: 'moved'}, 'sent moved_on', false], [{after: 'form'}, 'sent form_open', false], [{after: ''}, 'sent answered', false], [{after: 'form', missing: ['Phone']}, 'idle not_taken', true]]) {
    const w = await sendWorld({page, clicks: sendsOnce});
    await w.view.onSend();
    w.press.answered(answer(303, w.sent)); await settled();
    assert.deepEqual([w.said.at(-1), w.reads], [said, [5]], 'the read is told which document is the old one');
    assert.ok(!w.said.slice(0, -1).includes('sent answered'), 'the person is not asked while the page is still read');
    await w.view.onSend();
    assert.equal(w.said.filter(line => line === 'asking').length, again ? 2 : 1, said);
    assert.equal(new Set(w.asked).size, 1, 'the same one attempt');
  }
});

// Which page has a check (a badge, a box, no answer): desktop/integration/extension/night-real-check.test.mjs.
test('a check judged on a form just held is reported before any press, once, and presses nothing (24 Dec 2026)', async () => {
  let clicks = 0;
  const w = await sendWorld({clicks: () => { clicks += 1; }});
  await w.press.checkStands(w.page);
  await w.press.checkStands(w.page);
  assert.deepEqual([w.told, w.said.filter(step => /check/.test(step)), w.asked, clicks], [[{check: true}], ['check true'], [], 0]);
  await w.press.checkStands({});   // a page nobody holds
});

test('never past an unsolved check: Send clicks nothing, and the drawer goes on once it is solved', async () => {
  let clicks = 0;
  const w = await sendWorld({find: 'check', clicks: () => { clicks += 1; }, page: {check: true}});
  await w.view.onSend();
  assert.deepEqual([clicks, w.asked, w.said.slice(-2)], [0, [], ['check true', 'idle not_pressed']]);
  const rested = () => new Promise(done => { setTimeout(done, 20); });
  w.view.onEdited(); await rested();
  assert.equal(w.said.at(-1), 'idle not_pressed', 'still there');
  w.shows = {known: false}; w.view.onEdited(); await rested();
  assert.equal(w.said.at(-1), 'idle not_pressed', 'a page that could not be read has not solved it');
  w.shows = {after: 'moved'}; w.view.onEdited(); await rested();
  assert.deepEqual([w.said.at(-1), w.told.at(-1), w.asked], ['check false', {check: false}, []], 'nothing was sent, so nothing is called sent');
});

test('a check that comes up after our click: its own traffic is not the application, a request to the employer may be', async () => {
  for (const [url, said] of [['https://check.example.net/look', 'idle not_pressed'], [`${FORM}/api`, 'sent no_answer']]) {
    const w = await sendWorld({page: {check: true}, clicks: world => world.post(url)});
    await w.view.onSend();
    assert.deepEqual(w.said.slice(-2), ['check true', said]);
  }
});
