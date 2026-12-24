// The live view never shows a broken image (owner screenshot, 28 Oct 2026: "let's have a nicer UI handling when we cannot show the live preview for some reason,
// instead of this broken image"), and nothing streams until the person asks (owner, 5 Nov 2026: the preview "should not show by default, only on request";
// "Try again" for ever on a page that was gone). renderer/live-frames.js stageState decides what the stage draws.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createSteadyGate, stageState, wheelGoesToPage} from '../../../renderer/live-frames.js';

const CLOSED = 'This application\'s form is no longer open in Jobadabra\'s browser: it was stopped, cancelled or the app restarted. Open in my browser opens the job in your own browser.';

test('hidden: the note and Watch live; a filling card and one that takes clicks say different things', () => {
  const off = stageState({kind: 'hidden'});
  assert.deepEqual([off.kind, off.title, off.action], ['off', 'The page is hidden', 'Watch live']);
  assert.match(off.text, /fills in Jobadabra's hidden browser.*only when you ask/);
  assert.match(stageState({kind: 'hidden', input: true}).text, /review it, click and type in it/);
});

test('opening: "opening" until a picture is painted; showing: the picture', () => {
  assert.equal(stageState({kind: 'opening'}).kind, 'waiting');
  assert.deepEqual(stageState({kind: 'showing'}), {kind: 'picture'});
});

test('a closed page says why and offers nothing to press: asking again never brings it back', () => {
  const closed = stageState({kind: 'closed', note: CLOSED});
  assert.deepEqual([closed.kind, closed.title, closed.text, closed.action], ['closed', 'The page is closed', CLOSED, '']);
});

test('a failed open of a page that exists says so and offers Watch live again; no state says "Try again"', () => {
  const failed = stageState({kind: 'hidden', note: 'The live page could not be opened. Press Watch live to ask again, or use Open in my browser.'});
  assert.deepEqual([failed.kind, failed.action], ['off', 'Watch live']);
  assert.match(failed.text, /could not be opened/);
  for (const state of [{}, {kind: 'opening'}, {kind: 'closed', note: CLOSED}, {kind: 'hidden', note: 'The live page could not be opened.'}, {input: true}]) {
    const out = stageState(state);
    assert.ok(!/try again/i.test(JSON.stringify(out)), JSON.stringify(state));
    if (out.kind !== 'picture') assert.ok(out.title.length > 5 && out.text.length > 5, out.kind);
  }
});

// Why (A170, owner live on 0.9.93, 22 Dec 2026): the card above grew and pushed the picture down while the person was clicking, so the click landed elsewhere on the employer's page.
test('a press counts only on a picture that has stood still for half a second', () => {
  let now = 1000;
  const gate = createSteadyGate(() => now);
  gate.see('0,100,800');   // first sight: not a move
  assert.equal(gate.steady(), true);
  now += 100; gate.see('0,150,800');   // pushed down
  assert.equal(gate.steady(), false);
  now += 499; gate.see('0,150,800');
  assert.equal(gate.steady(), false);
  now += 1;
  assert.equal(gate.steady(), true, 'still for 500 ms');
  gate.see('0,150,800|0,300');   // the page inside the picture scrolled
  assert.equal(gate.steady(), false);
});

// Why (A170, owner live on 0.9.93, 22 Dec 2026): scrolling over the live view scrolled the employer's page and the drawer together, moving the picture 78 px under the pointer.
test('a wheel moves one thing: the page only when the window\'s own scroll can be stopped', () => {
  assert.equal(wheelGoesToPage({cancelable: true}, true), true);
  assert.equal(wheelGoesToPage({cancelable: false}, true), false, 'the drawer is already scrolling: it keeps the gesture');
  assert.equal(wheelGoesToPage({cancelable: true}, false), false, 'the page is being filled');
});

// The window's side of A170: the press and its release are both held back when the picture has just moved under the pointer, and the picture says so.
test('wired to the picture: a press just after it moved sends neither the press nor its release', async () => {
  const sent = [], handlers = {}, said = [];
  const node = () => new Proxy({appendChild(child) { said.push(child); return child; }}, {get: (own, key) => own[key] ?? (key === 'then' ? undefined : () => {}), set: (own, key, value) => { own[key] = value; return true; }});   // any other call does nothing
  globalThis.window = {pilot: {liveInput: async (_, message) => { sent.push(message); return {}; }}};
  globalThis.document = {createElement: node, body: node(), addEventListener() {}};
  globalThis.window.addEventListener = () => {};
  globalThis.Node = class {};   // components.js draws at import time, so the module is loaded here
  const {wireInput} = await import('../../../renderer/pages/live-stage.js');
  let top = 100, width = 0;
  const img = {isConnected: false, addEventListener: (type, fn) => { handlers[type] = fn; }, getBoundingClientRect: () => ({left: 0, top: width ? top : 0, width, height: 450})};
  const v = {id: 'a', img, screen: {addEventListener() {}, focus() {}, parentNode: node()}, w: 800, h: 450, sx: 0, sy: 40, shape: '800x450|2400', takes: () => true};
  const timer = globalThis.setInterval, watches = [], cleared = [];
  const stop = globalThis.clearInterval;
  globalThis.setInterval = fn => watches.push(fn);
  globalThis.clearInterval = id => cleared.push(id);
  wireInput(v);
  assert.equal(watches.length, 0, 'no timer until a picture or a pointer');
  v.place();   // the first picture, before it is laid out
  width = 800;
  const press = () => { handlers.mousedown({clientX: 10, clientY: 110, buttons: 1}); handlers.mouseup({clientX: 10, clientY: 110, buttons: 0}); };
  press();
  assert.deepEqual(sent.map(m => m.type), ['mousePressed', 'mouseReleased'], 'a still picture takes the click');
  assert.deepEqual([sent[0].sx, sent[0].sy], [0, 40], 'the press says where its picture was');
  assert.equal(sent[0].shape, '800x450|2400', 'and the page shape it showed (live press, e03f0dca): another page under the same scroll takes no press');
  top = 178;   // pushed down under the pointer
  press();
  assert.equal(sent.length, 2, 'nothing more was sent');
  assert.equal(said.length, 1, 'the picture says why');
  assert.equal(watches.length, 1, 'one watch, however often it was asked');
  watches[0]();   // the picture is not in the page: the watch ends itself
  assert.deepEqual(cleared, [1]);
  globalThis.setInterval = timer; globalThis.clearInterval = stop;
  clearTimeout(v.holdTimer);
  delete globalThis.window; delete globalThis.document; delete globalThis.Node;
});

// Live press (seen live in 0.9.110, e03f0dca: the owner had zoomed 50 %, 150 %, back to 100 % and gone Small to Large): a point on the picture maps to the same page point whatever the
// picture's zoom, the drawer's size or the page's scroll, because the mapping reads the picture's box at the press and the page size it shows. Guard of renderer/live-card.js toPage.
test('live press: a point on the picture lands on the same page point at every zoom, size and scroll', async () => {
  const {toPage} = await import('../../../renderer/live-card.js');
  const page = {w: 1440, h: 813}, targets = [[617, 352], [5, 5], [1435, 808]];
  for (const zoom of [50, 100, 150]) for (const drawer of [600, 1248]) for (const scrolled of [0, 340]) {
    const width = drawer * zoom / 100, box = {left: 16, top: 94 - scrolled, width, height: width * page.h / page.w};   // the window's own scroll moves the picture's box, not the page
    for (const [x, y] of targets) {
      const at = toPage(box.left + x * width / page.w, box.top + y * box.height / page.h, box, page.w, page.h);
      assert.deepEqual([at.x, at.y], [x, y], `zoom ${zoom}, drawer ${drawer}, window scroll ${scrolled}`);
    }
  }
});
