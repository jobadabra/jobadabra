// The Applying tab the person was on comes back when the window starts again (A210, owner, 0.9.97: "refreshing/restarting in Applying screen doesn't rememember/keep the same tab").
// Each start is a fresh copy of the page's module over the same storage; the real refresh and restart are integration/app/applying-tab-kept.test.js.
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot.state = async () => ({settings: {}});
const doc = globalThis.document, find = doc.getElementById.bind(doc);
doc.getElementById = id => find(id) || (() => { const node = Object.assign(doc.createElement('div'), {id}); doc.body.append(node); return node; })();
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const kept = new Map();
Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {getItem: key => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, String(value)); }}});
const {shared} = await import('../../../renderer/pages/shared.js');

let starts = 0;
/** The window started again: a new ready-tab.js with nothing in memory. -> its module */
async function start() {
  delete shared.applyingStage;
  const page = await import(`../../../renderer/pages/ready-tab.js?start=${++starts}`);
  page.init({sessions: () => [], logo: () => null, open: {}});
  return page;
}
const said = name => Object.assign(new Event('pipeline-first'), {detail: name});
const shown = () => doc.getElementById('ss-apps').getAttribute('aria-labelledby');
beforeEach(() => kept.clear());

for (const tab of ['filling', 'needs', 'ready', 'sent']) {
  test(`${tab} comes back, over the first tab the app would choose`, async () => {
    (await start()).showApplyingTab(tab);
    await start();
    assert.equal(shown(), `ss-tab-${tab}`);
    assert.equal([...kept.values()].join(), tab);
  });
}

test('the app\'s own first choice is not kept; a link that names a tab wins; an unknown kept name is ignored', async () => {
  await start();
  doc.dispatchEvent(said('needs'));
  assert.equal(kept.size, 0);
  (await start()).showApplyingTab('sent');
  const page = await start();
  page.showApplyingTab('ready');
  assert.equal(shown(), 'ss-tab-ready');
  kept.set([...kept.keys()][0], 'gone');
  await start();
  assert.notEqual(shown(), 'ss-tab-gone');
});
