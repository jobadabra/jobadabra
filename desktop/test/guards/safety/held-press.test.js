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
  assert.deepEqual([again, new Set(w.asked).size], [[{state: 'sent', reason: 'no_answer'}], 1]);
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
