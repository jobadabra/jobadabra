// Closing or reloading the window with unsaved edits asks first (lib/unsaved-guard.js; owner, 18 Oct 2026, UI redesign D2); a hidden test window never waits;
// a quit that met the edits goes on after Leave (the app stayed with no window).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {guardUnsaved, UNSAVED_DIALOG} from '../../../lib/unsaved-guard.js';

const tick = () => new Promise(resolve => setImmediate(() => setImmediate(resolve)));
// A page that holds its unload: leave(how) is the person's close, reload or quit; `gone` fills when the page is really let go.
function page({ask, hidden = false, app = null}) {
  const handlers = {}, win = {}, gone = [];
  const contents = {on: (name, fn) => { handlers[name] = fn; }, reload: () => leave('reload')};
  const window = {on: (name, fn) => { win[name] = fn; }, close: () => leave('close')};
  function leave(how) {
    if (how !== 'reload') win.close?.();
    let left = false; handlers['will-prevent-unload']({preventDefault: () => { left = true; }});
    if (left) gone.push(how);
  }
  if (app) app.quit = () => { app.quits++; app.asked?.(); leave('quit'); };
  guardUnsaved(contents, {ask, window, hidden, app, later: fn => fn()});
  return {leave, gone, loaded: () => handlers['did-finish-load']()};
}
const fakeApp = () => { const app = {quits: 0, on: (name, fn) => { app.asked = fn; }, removeListener: () => {}}; return app; };

test('Stay keeps the window and its drafts; Leave without saving does what was asked: the close, or the reload', async () => {
  const stay = page({ask: async () => 0});
  stay.leave('close'); await tick();
  assert.deepEqual(stay.gone, []);
  for (const how of ['close', 'reload']) {
    let asked = null;
    const go = page({ask: async options => { asked = options; return 1; }});
    go.leave(how);
    assert.deepEqual(go.gone, [], 'the page is held while the person is asked');
    await tick();
    assert.deepEqual(go.gone, [how]);
    assert.deepEqual(asked.buttons, ['Stay', 'Leave without saving']);
  }
  assert.equal(UNSAVED_DIALOG.cancelId, 0, 'Esc stays');
});

test('a second close while the question is open asks nothing more; after a reload it asks again; a question that fails stays', async () => {
  let times = 0, answer;
  const twice = page({ask: () => { times++; return new Promise(resolve => { answer = resolve; }); }});
  twice.leave('reload'); twice.leave('reload');
  assert.equal(times, 1);
  answer(1); await tick(); assert.deepEqual(twice.gone, ['reload']);
  twice.loaded(); twice.leave('reload'); assert.equal(times, 2);
  const failed = page({ask: async () => { throw new Error('no window'); }});
  failed.leave('close'); await tick(); assert.deepEqual(failed.gone, []);
});

test('a hidden test window leaves without a dialog', () => {
  const hidden = page({ask: () => { throw new Error('no dialog in a hidden run'); }, hidden: true});
  hidden.leave('close');
  assert.deepEqual(hidden.gone, ['close']);
});

test('a quit that met unsaved edits goes on after Leave without saving; Stay cancels it; closing the window alone never quits', async () => {
  const app = fakeApp(), left = page({ask: async () => 1, app});
  app.asked(); left.leave('quit'); await tick();
  assert.deepEqual([app.quits, left.gone], [1, ['quit']], 'the cancelled quit is asked again, else the app stayed with no window');
  const app2 = fakeApp(), stayed = page({ask: async () => 0, app: app2});
  app2.asked(); stayed.leave('quit'); await tick();
  assert.deepEqual([app2.quits, stayed.gone], [0, []]);
  const app3 = fakeApp(), closed = page({ask: async () => 1, app: app3});
  closed.leave('close'); await tick();
  assert.deepEqual([app3.quits, closed.gone], [0, ['close']], 'closing the window is not quitting');
});

test('"Leave without saving" counts for that one leaving: a quit held and taken back asks again at the next close', async () => {
  const app = fakeApp(); let times = 0;
  const one = page({ask: async () => { times++; return 1; }, app});
  app.quit = () => { app.quits++; app.asked({defaultPrevented: true}); };   // work still runs: the quit check holds it, and the person keeps working
  app.asked({}); one.leave('quit'); await tick();
  assert.deepEqual([times, app.quits, one.gone], [1, 1, []]);
  one.leave('close');
  assert.deepEqual(one.gone, [], 'the edits are not dropped unasked');
  await tick();
  assert.deepEqual([times, app.quits, one.gone], [2, 1, ['close']], 'and the close closes; it does not quit');
});
