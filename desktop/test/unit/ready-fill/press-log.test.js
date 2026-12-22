// The live view's one log line per press (A207): what was under it and whether a list opened, never the page's words or anything typed.
import {test} from 'node:test';
import assert from 'node:assert/strict';

const at = {t: 'mouse', type: 'mousePressed', button: 'left', x: 700, y: 400, zoom: 125};
const page = reads => { const sent = []; return {sent, send: async (method, params) => { sent.push([method, params]); return {result: {value: reads.shift()}}; }}; };
const closed = {tag: 'button', role: 'combobox', expanded: 'false', lists: 0, scrollX: 0, scrollY: 3685, scale: 1};

test('a press that went to the page says the element under it and whether a list opened', async () => {
  const {watchPress} = await import('../../../lib/press-log.js'), lines = [];
  const cdp = page([closed, {...closed, expanded: 'true', lists: 1}]);
  await watchPress(cdp, at, line => lines.push(line), {wait: async () => {}})();
  assert.deepEqual(lines, [{sent: true, why: '', tag: 'button', role: 'combobox', expanded: 'false', expandedAfter: 'true', listOpened: true, scrollX: 0, scrollY: 3685, scale: 1, zoom: 125}]);
  assert.equal(cdp.sent[0][0], 'Runtime.evaluate');
});

test('a dropped press says why, and nothing the page wrote reaches the line', async () => {
  const {watchPress} = await import('../../../lib/press-log.js'), lines = [];
  const hostile = {tag: 'John Smith, 12 Main Street', role: 'my salary is 100', expanded: 'x y', lists: '2', scrollY: 'secret', value: 'typed words', text: 'question'};
  await watchPress(page([hostile, hostile]), at, line => lines.push(line), {wait: async () => {}})('page-scrolled');
  assert.deepEqual(lines, [{sent: false, why: 'page-scrolled', tag: '', role: '', expanded: '', scrollX: 0, scrollY: 0, scale: 0, zoom: 125}]);
});

test('a page that cannot answer still leaves the line', async () => {
  const {watchPress} = await import('../../../lib/press-log.js'), lines = [];
  await watchPress({send: async () => { throw new Error('gone'); }}, at, line => lines.push(line), {wait: async () => {}})();
  assert.deepEqual(lines, [{sent: true, why: '', tag: '', role: '', expanded: '', expandedAfter: '', listOpened: null, scrollX: 0, scrollY: 0, scale: 0, zoom: 125}]);
});
