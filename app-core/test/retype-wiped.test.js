// The fill types a box again, once, when a page's own autofill emptied it after the upload; never a box the person touched or the page filled (tools/browser-form-fastpath.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function page(clock = {now: 0}, {realTyping = false} = {}) {
  class HTMLInputElement {
    constructor(id, type = 'text') {
      this.id = id; this.name = id; this.type = type; this.tagName = 'INPUT'; this.labels = []; this.disabled = false; this.readOnly = false;
      this.isConnected = true; this.listeners = [];
    }
    getClientRects() { return [1]; }
    getAttribute(name) { return this.attrs?.[name] ?? null; }
    setAttribute(name, value) { (this.attrs ||= {})[name] = String(value); }
    hasAttribute(name) { return !!this.attrs && name in this.attrs; }
    removeAttribute(name) { if (this.attrs) delete this.attrs[name]; }
    matches(selector) { return selector.includes(`input[type="${this.type}"]`); }
    addEventListener(type, fn) { if (type === 'input') this.listeners.push(fn); }
    dispatchEvent() {}
    focus() {}
    blur() {}
  }
  Object.defineProperty(HTMLInputElement.prototype, 'value', {get() { return this._value || ''; }, set(value) { this._value = value; }});
  class HTMLTextAreaElement {}
  const boxes = ['first', 'last', 'link', 'mail'].map(id => new HTMLInputElement(id));
  const window = {__jobPilottoGuardActive: true};
  const code = fs.readFileSync(new URL('../../tools/browser-form-fastpath.js', import.meta.url), 'utf8');
  const context = vm.createContext({window, document: {querySelectorAll: () => boxes}, HTMLInputElement, HTMLTextAreaElement,
    getComputedStyle: () => ({visibility: 'visible'}), Event: class {}, Date: Object.assign(function () { return new globalThis.Date(clock.now); }, {now: () => clock.now}),
    setInterval: fn => { clock.tick = fn; return 1; }, clearInterval: () => { clock.tick = null; }});
  // The one attempt log the retypes ask (extension/page/attempts.js), loaded first as everywhere the fastpath runs.
  vm.runInContext(fs.readFileSync(new URL('../../extension/page/attempts.js', import.meta.url), 'utf8'), context);
  // Rung 0's page side (extension/page/fill-verify.js): where it is loaded (every page the extension fills), a box can be handed to real typing.
  if (realTyping) vm.runInContext(fs.readFileSync(new URL('../../extension/page/fill-verify.js', import.meta.url), 'utf8'), context);
  vm.runInContext(code, context);
  window.__jobPilottoFillKnownFields(boxes.map(box => ({field: box.id, value: `typed-${box.id}`})));
  // A re-render: the element leaves the page, a new empty one with the same id takes its place.
  const replace = index => { const old = boxes[index], fresh = new HTMLInputElement(old.id); old.isConnected = false; old._value = ''; boxes[index] = fresh; return fresh; };
  return {window, boxes, replace};
}

test('a box the page emptied after the fill is typed again, once', () => {
  const {window, boxes} = page();
  boxes[0]._value = ''; boxes[1]._value = '';
  assert.equal(window.__jobadabraRetypeWiped(), 2);
  assert.deepEqual(boxes.map(box => box.value), ['typed-first', 'typed-last', 'typed-link', 'typed-mail']);
  boxes[0]._value = '';
  assert.equal(window.__jobadabraRetypeWiped(), 1, 'a page that empties it again is typed into again');
  assert.equal(boxes[0].value, 'typed-first');
});

test('a page that keeps clearing a box is typed into a few times, then left, and the field is named', () => {
  const {window, boxes} = page();
  let typed = 0;
  for (let round = 0; round < 12; round++) { boxes[0]._value = ''; typed += window.__jobadabraRetypeWiped(); }
  assert.equal(typed, window.__jobadabraAttempts.CAP, 'the box\'s one attempt log: a few tries in all (page/attempts.js)');
  assert.equal(boxes[0].value, '');
  assert.equal(JSON.stringify(window.__jobadabraRetypeGaveUp()), JSON.stringify([{field: 'first', times: window.__jobadabraAttempts.CAP}]));
  assert.deepEqual(boxes.slice(1).map(box => box.value), ['typed-last', 'typed-link', 'typed-mail']);
});

test('the watch outlives its first window while the page keeps emptying, and catches a wipe after 15 s', () => {
  const clock = {now: 1000};
  const {window, boxes} = page(clock);
  window.__jobadabraRetypeWiped(15000);
  clock.now += 14000; boxes[1]._value = ''; clock.tick();
  assert.equal(boxes[1].value, 'typed-last', 'a wipe late in the window is typed again');
  clock.now += 14000; boxes[1]._value = ''; clock.tick();
  assert.equal(boxes[1].value, 'typed-last', 'that retype extended the watch: a second wipe 14 s later is still caught');
  clock.now += 120000; clock.tick();
  assert.equal(clock.tick, null, 'the watch ends, whatever the page does (hard cap)');
});

test('a box the person touched, or the page filled itself, is never typed over', () => {
  const {window, boxes} = page();
  boxes[0]._value = ''; boxes[0].listeners.forEach(fn => fn({isTrusted: true}));   // the person cleared it
  boxes[1]._value = 'the page wrote this';
  boxes[2]._value = ''; boxes[2].listeners.forEach(fn => fn({isTrusted: false}));   // a script's event is not the person
  assert.equal(window.__jobadabraRetypeWiped(), 1);
  assert.equal(boxes[0].value, '');
  assert.equal(boxes[1].value, 'the page wrote this');
  assert.equal(boxes[2].value, 'typed-link');
});

test('a box the page replaced by a new element (a re-render keeps its id) is found again and typed', () => {
  const {window, boxes, replace} = page();
  const old = boxes[0];
  const fresh = replace(0);   // the old element is gone from the page, a new empty one stands in its place
  assert.equal(fresh.value, '');
  assert.equal(window.__jobadabraRetypeWiped(), 1);
  assert.equal(fresh.value, 'typed-first');
  assert.equal(old.isConnected, false);
});

test('a replaced box the person touched is left alone', () => {
  const {window, boxes, replace} = page();
  boxes[0].listeners.forEach(fn => fn({isTrusted: true}));
  const fresh = replace(0);
  assert.equal(window.__jobadabraRetypeWiped(), 0);
  assert.equal(fresh.value, '');
});

test('a box the page put back on a bare country code (a phone widget\'s own "+972") is typed again; any other value the page wrote stays', () => {
  const {window, boxes} = page();
  boxes[0]._value = '+972'; boxes[1]._value = '+41'; boxes[2]._value = '+41 79 5'; boxes[3]._value = 'the page wrote this';
  assert.equal(window.__jobadabraRetypeWiped(), 2);
  assert.deepEqual(boxes.map(box => box.value), ['typed-first', 'typed-last', '+41 79 5', 'the page wrote this']);
});

// Why (17 Dec 2026, the owner's Grafana and GitLab forms on job-boards.greenhouse.io: "The site did not keep the answer after 3 tries"): each box held what the script set, then the page
// emptied it; every later try was another script set (this watch, then the repair's retype), so the box spent its 3 tries and real typing, the one try such a page keeps, never ran.
test('a box the page empties after it held is handed to real typing once, not set again by script; after real typing the watch types it as before', () => {
  const {window, boxes} = page({now: 0}, {realTyping: true});
  boxes[0]._value = '';
  assert.equal(window.__jobadabraRetypeWiped(), 1, 'counted: the caller runs the real-typing pass next');
  assert.equal(boxes[0].value, '', 'no script set on a box whose script set was thrown away');
  assert.deepEqual(JSON.parse(JSON.stringify(window.__jobadabraNotTakenAll())), [['first', 'typed-first']], 'rung 0 types it for real (page/fill-verify.js)');
  assert.equal(window.__jobadabraAttempts.count(boxes[0]), 0, 'handing it over spends none of its tries');
  assert.equal(window.__jobadabraRetypeWiped(), 0, 'while it waits for real typing, no script set spends its tries');
  assert.equal(boxes[0].value, '');
  boxes[0]._value = 'typed-first';   // real typing took it (page/fill-verify.js __jobadabraTakenNow)
  assert.equal(window.__jobadabraTakenNow('first'), true);
  boxes[0]._value = '';
  assert.equal(window.__jobadabraRetypeWiped(), 1, 'emptied again after real typing took it (a page\'s own autofill): typed again as before, within its tries');
  assert.equal(boxes[0].value, 'typed-first');
});

test('without real typing on the page (an older page script), a wiped box is typed again by script as before', () => {
  const {window, boxes} = page();
  boxes[0]._value = '';
  assert.equal(window.__jobadabraRetypeWiped(), 1);
  assert.equal(boxes[0].value, 'typed-first');
});

// Why (Claude review on #4862): a box handed to real typing must not wait for good: once real typing ran and lost it, or never came within a minute, the watch types it by script again.
test('the wait for real typing ends when real typing ran and the page still emptied it, or after a minute without it', () => {
  const clock = {now: 1000};
  const {window, boxes} = page(clock, {realTyping: true});
  boxes[0]._value = ''; boxes[1]._value = '';
  assert.equal(window.__jobadabraRetypeWiped(), 2, 'both handed to real typing');
  assert.equal(window.__jobadabraRetypeWiped(), 0, 'both wait');
  boxes[0].setAttribute('data-jobadabra-real', 'lost');   // real typing ran on the first; the page emptied it again
  assert.equal(window.__jobadabraRetypeWiped(), 1, 'the first is typed by script again; the second still waits');
  assert.deepEqual([boxes[0].value, boxes[1].value], ['typed-first', '']);
  clock.now += 61000;   // real typing never reached the second (a debugger turn that failed)
  assert.equal(window.__jobadabraRetypeWiped(), 1, 'after a minute the second is typed by script again');
  assert.equal(boxes[1].value, 'typed-last');
});

// Why (18 Dec 2026, page-cases shard 1/3 red at random on phone-widget-reverts-typed-1 and upload-autofill-clears-typed-1, runs 50280572146 and #4870's): the page emptied the box after the
// climb's last real-typing pass (ladder/fill-climb.js); the watch handed it to real typing that never came again (a second fill's pass came only when the panel's second ask did not join
// the running fill), and the box stayed empty. After the last pass the watch types it by script, as before #4862.
test('after the fill\'s last real-typing pass, a box the page empties is typed again by script, not handed to real typing that never comes', () => {
  const {window, boxes} = page({now: 0}, {realTyping: true});
  window.__jobadabraRealTypingOver();   // the climb's last pass ran (ladder/fill-climb.js)
  boxes[0]._value = '+972';
  assert.equal(window.__jobadabraRetypeWiped(), 1);
  assert.equal(boxes[0].value, 'typed-first', 'typed by script at once');
  assert.deepEqual(JSON.parse(JSON.stringify(window.__jobadabraNotTakenAll())), [], 'not handed to a real-typing pass that will not run');
});

test('a new fill on the same page hands a wiped box to its own real-typing passes again', () => {
  const {window, boxes} = page({now: 0}, {realTyping: true});
  window.__jobadabraRealTypingOver();
  window.__jobadabraRealTypingNew();   // the page scripts injected again at the next fill's start (page/fill-verify.js)
  boxes[0]._value = '';
  assert.equal(window.__jobadabraRetypeWiped(), 1);
  assert.equal(boxes[0].value, '', 'left to the new fill\'s real typing');
});
