// Live press (seen live in 0.9.110, session e03f0dca, owner via coordinator 27): a press on a stream picture landed on a <ul>, off the option it was aimed at.
// A picture says the page's viewport size and shape (size + length); a press on a picture of a page that has since changed is refused and redrawn (ready-fill/live.mjs). Fakes only: no browser.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {attachLive} from '../../../ready-fill/live.mjs';

/** A channel and a CDP session that answer what attachLive asks; `metrics()` is the page's layout as it stands. */
function fakes(metrics = () => ({cssVisualViewport: {clientWidth: 1280, clientHeight: 720}})) {
  const sent = [], calls = [], handlers = new Map();
  let onMessage = null, onClose = null;
  const channel = {send: message => sent.push(message), onMessage: fn => { onMessage = fn; }, onClose: fn => { onClose = fn; }};
  const cdp = {
    on: (event, fn) => handlers.set(event, fn),
    detach: async () => calls.push(['detach']),
    send: async (method, params = {}) => {
      calls.push([method, params]);
      if (method === 'Page.captureScreenshot') return {data: 'first-jpeg'};
      if (method === 'Page.getLayoutMetrics') return metrics();
      if (method === 'Runtime.evaluate') return {};
      return {};
    },
  };
  return {channel, cdp, sent, calls, emit: (event, params) => handlers.get(event)?.(params), message: m => onMessage(m), close: () => onClose()};
}
// Live press (seen live in 0.9.110, session e03f0dca, owner via coordinator 27): two presses on an option landed on a <ul>. A stream picture took its page size from the screencast's own
// metadata, while the still picture and the guard read the page's viewport; where the two differ, every press on a stream picture lands shifted.
test('live press: a stream picture carries the page viewport size, not the screencast metadata', async () => {
  const f = fakes();
  await attachLive(f.channel, f.cdp);
  await f.emit('Page.screencastFrame', {data: 'x', sessionId: 1, metadata: {deviceWidth: 1000, deviceHeight: 640, timestamp: Date.now() / 1000 + 1}});   // clock: relative a capture after the page's last reading, which the code takes from the same clock
  for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
  const frame = f.sent.filter(m => m.kind === 'frame').at(-1);
  assert.deepEqual([frame.w, frame.h], [1280, 720], 'the size the guard reads (Page.getLayoutMetrics), the same as the still picture');
  f.close();
});

// The second press used a picture 75 s old: a page that changed its size or length since the picture takes no press; a fresh picture follows and the viewer is told.
test('live press: a press on a picture of a page that has since changed size or length never reaches the page', async () => {
  let height = 2400, width = 1280;
  const f = fakes(() => ({cssVisualViewport: {pageX: 0, pageY: 900, clientWidth: width, clientHeight: 720}, cssContentSize: {width, height}}));
  const at = {t: 'mouse', x: 10, y: 20, button: 'left', clickCount: 1, buttons: 1}, said = [];
  await attachLive(f.channel, f.cdp, {watchPress: () => why => said.push(why || 'sent')});
  const first = f.sent.filter(m => m.kind === 'first').at(-1);
  assert.equal(first.shape, '1280x720|2400', 'each picture says the page shape it shows');
  const turns = async () => { for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve)); };
  const mice = () => f.calls.filter(([method]) => method === 'Input.dispatchMouseEvent').length;
  height = 2600;   // an answer opened a block above: the same scroll, another page under it
  f.message({...at, type: 'mousePressed', sx: 0, sy: 900, shape: first.shape}); f.message({...at, type: 'mouseReleased'});
  await turns();
  assert.deepEqual([said, mice()], [['page-changed'], 0]);
  assert.equal(f.sent.filter(m => m.kind === 'moved').length, 1, 'the viewer is told at once');
  assert.equal(f.sent.filter(m => m.kind === 'first').at(-1).shape, '1280x720|2600', 'and gets the page as it stands');
  f.message({...at, type: 'mousePressed', sx: 0, sy: 900, shape: '1280x720|2600'}); f.message({...at, type: 'mouseReleased'});
  await turns();
  assert.equal(mice(), 2, 'a press on the page as it stands goes through');
  width = 1000;   // the hidden window was resized
  f.message({...at, type: 'mousePressed', sx: 0, sy: 900, shape: '1280x720|2600'}); f.message({...at, type: 'mouseReleased'});
  await turns();
  assert.deepEqual([said.at(-1), mice()], ['page-changed', 2]);
  f.close();
});
