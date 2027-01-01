// Guard: data — while our servers run Always on, the own-accounts card shows only that; its setup would let a person start a second way searching the same jobs.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {document, window} = globalThis;
window.pilot = new Proxy({}, {get: (known, name) => known[name] || (async () => ({}))});
const {shared} = await import('../../../renderer/pages/shared.js');
const card = await import('../../../renderer/pages/always-on-choice.js');
const $ = id => document.getElementById(id);
const SENTENCE = 'Always on runs on our servers now. To use your own accounts, turn it off there first.';

test('the own-accounts setup is hidden while our servers run Always on, and comes back once it is off there', () => {
  document.body.replaceChildren();
  for (const id of ['setting-cloud', 'setting-hosted']) { const node = document.createElement('div'); node.id = id; document.body.append(node); }
  const show = on => { shared.state = {settings: {}}; shared.hosted = {available: true, open: true, canRun: true, on}; card.draw(); };
  shared.state = {settings: {}}; shared.hosted = {available: true, open: true, canRun: true};
  card.mountChoice();
  show(true);
  card.pick('own');
  assert.equal($('setting-cloud').hidden, true);
  assert.equal($('aon-choice-note').textContent, SENTENCE);
  card.pick('ours');
  assert.equal($('aon-choice-note').textContent, '');
  assert.equal($('setting-hosted').hidden, false);
  card.pick('own');
  show(false);
  assert.equal($('setting-cloud').hidden, false);
  assert.equal($('aon-choice-note').textContent, '');
});
