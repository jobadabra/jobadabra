// A tick in the app on a long agreement (A114): two with the same first 120 characters are told apart by the field's key, and a reopened form's new keys tick nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {test} from 'node:test';

const code = fs.readFileSync(new URL('../../../../extension/page/tick-ask.js', import.meta.url), 'utf8');
const LEAD = 'I certify that every answer in this application is my own work and true to the best of my knowledge, and I accept that in such a case';
const ONE = `${LEAD} a false one ends the process.`, TWO = `${LEAD} you may check my references.`;
function page(keys) {
  const boxes = keys.map(key => ({checked: false, disabled: false, isConnected: true, dataset: {jobadabraKey: key}, matches: () => true}));
  const window = {
    __jobadabraPanelForm: {clean: text => String(text).trim(), fields: () => boxes.map((box, at) => ({el: box, label: [ONE, TWO][at]}))},
    __jobadabraOpenAsks: ([field]) => [{key: field.el.dataset.jobadabraKey, text: `text of ${field.label}`}],
  };
  vm.runInNewContext(code, {window, __jobadabraPress: box => { box.checked = !box.checked; }, setTimeout});
  return {tick: window.__jobadabraTickAsk, boxes};
}
const ask = (key, label) => ({key, label, text: `text of ${label}`, tick: true});

test('two agreements with the same first 120 characters: the tick goes to the one with the key', async () => {
  assert.equal(ONE.slice(0, 120), TWO.slice(0, 120));
  const {tick, boxes} = page(['a-1', 'a-2']);
  assert.equal(await tick(ask('a-2', TWO)), true);
  assert.deepEqual(boxes.map(box => box.checked), [false, true]);
});

test('a reopened form with new keys: the old ask ticks neither', async () => {
  const {tick, boxes} = page(['b-1', 'b-2']);
  assert.equal(await tick(ask('a-2', TWO)), false);
  assert.deepEqual(boxes.map(box => box.checked), [false, false]);
});
