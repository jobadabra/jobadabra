// Guard: safety — a form our server holds open sends only after the person's own press in its live view and the site's one reserved attempt; without it a held page could send an application by itself, or twice.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createHeldPress, isPress} from '../../../ready-fill/held-press.mjs';
import {PRESSED_MS} from '../../../ready-fill/submit-gate.js';

const FORM = 'https://jobs.example.test/apply/1';
const pageAt = url => ({url: () => url});
const sendOf = (page, url = `${FORM}/submit`, {main = true, navigation = true} = {}) => ({url: () => url, isNavigationRequest: () => navigation, frame: () => ({page: () => page, url: () => page.url(), parentFrame: () => (main ? null : {})})});
function world(answer = async () => ({ok: true, attempt: 'a-1'})) {
  let at = 1000;
  const asked = [], told = [], opened = [], page = pageAt(FORM);
  const press = createHeldPress({reserve: async job => { asked.push(job); return answer(job); }, tell: (job, word) => told.push(word), egress: {allowOnce: (address, ms) => opened.push([address, ms])}, now: () => at});
  press.hold('j1', page);
  return {press, page, asked, told, opened, wait: ms => { at += ms; }};
}

test('a page that sends itself is refused, and never takes the attempt', async () => {
  const w = world();
  assert.equal(await w.press.allow(sendOf(w.page)), false);
  w.press.pressed(w.page); w.wait(PRESSED_MS + 1);
  assert.equal(await w.press.allow(sendOf(w.page)), false, 'a press from before does not count');
  assert.deepEqual([w.asked, w.opened], [[], []]);
});

test('the person\'s press lets the page send once the site has reserved the attempt; two requests of one press share it', async () => {
  const w = world();
  w.press.pressed(w.page);
  assert.deepEqual(await Promise.all([w.press.allow(sendOf(w.page)), w.press.allow(sendOf(w.page))]), [true, true]);
  assert.deepEqual([w.asked, w.told, w.press.stateOf('j1')], [['j1'], ['reserved'], {state: 'held', attempt: 'a-1'}]);
  assert.deepEqual(w.opened[0], [FORM, 30000], 'the floor opens for the page that sends');
  w.wait(PRESSED_MS + 1);
  assert.equal(await w.press.allow(sendOf(w.page)), false, 'also with the attempt in hand nothing goes without the person');
  w.press.pressed(w.page);
  assert.equal(await w.press.allow(sendOf(w.page)), true, 'the next step of a form that sends each step');
  assert.equal(w.asked.length, 1);
});

test('an attempt taken elsewhere is final; a site that did not answer is asked again only by the next press', async () => {
  const taken = world(async () => ({ok: false, error: 'already'}));
  taken.press.pressed(taken.page);
  assert.equal(await taken.press.allow(sendOf(taken.page)), false);
  taken.press.pressed(taken.page);
  assert.equal(await taken.press.allow(sendOf(taken.page)), false);
  assert.deepEqual([taken.asked.length, taken.told], [1, ['attempt_already_reserved']]);
  let down = true;
  const silent = world(async () => { if (down) throw new Error('network'); return {ok: true, attempt: 'a-2'}; });
  silent.press.pressed(silent.page);
  assert.equal(await silent.press.allow(sendOf(silent.page)), false, 'no answer never sends');
  down = false; silent.press.pressed(silent.page);
  assert.equal(await silent.press.allow(sendOf(silent.page)), true);
  assert.deepEqual(silent.told, ['reserve_failed', 'reserved']);
});

test('never LinkedIn, never another page, never after the page refused us', async () => {
  const w = world(), linkedin = pageAt('https://www.linkedin.com/jobs/view/1'), other = pageAt('https://other.example.test/');
  w.press.hold('j2', linkedin);
  w.press.pressed(linkedin); w.press.pressed(other); w.press.pressed(w.page);
  assert.equal(await w.press.allow(sendOf(linkedin, 'https://www.linkedin.com/apply')), false);
  assert.equal(await w.press.allow(sendOf(w.page, 'https://www.linkedin.com/apply')), false, 'nor a send from elsewhere to it');
  assert.equal(await w.press.allow(sendOf(w.page, 'https://elsewhere.example.test/submit')), false, 'the floor refuses another host: no attempt is spent on it');
  assert.equal(await w.press.allow(sendOf(other)), false);
  assert.equal(await w.press.allow({url: () => FORM, frame: () => { throw new Error('a service worker'); }}), false);
  const answer = (status, request) => ({status: () => status, request: () => request});
  w.press.answered(answer(403, sendOf(w.page, FORM, {main: false})));
  assert.equal(w.press.stateOf('j1').state, 'idle', 'an iframe\'s answer is not the page\'s');
  w.press.answered(answer(401, sendOf(w.page)));
  assert.equal(await w.press.allow(sendOf(w.page)), false);
  assert.deepEqual([w.asked, w.told], [[], ['send_not_allowed_here', 'send_not_allowed_here', 'other_host', 'blocked_status', 'blocked_status']]);
});

test('a page that refuses us while the site is asked is not sent to', async () => {
  let reply; const w = world(() => new Promise(done => { reply = done; }));
  w.press.pressed(w.page);
  const going = w.press.allow(sendOf(w.page));
  await new Promise(done => { setImmediate(done); });
  w.press.answered({status: () => 429, request: () => sendOf(w.page)});
  reply({ok: true, attempt: 'a-1'});
  assert.deepEqual([await going, w.press.stateOf('j1').state], [false, 'blocked']);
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
