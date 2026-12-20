// Guard: safety — Full automation never sends a declaration about the person (a public official, a conflict of interest) that our fill wrote and nothing they saved states.
// The person's own answer, a stated one, and a held one left empty are sent as before. Made-up form, in every kind of control.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {webcrypto} from 'node:crypto';
import {loadJsdom, openPage} from './helpers/page.js';
import {submissionPage} from '../../extension/background-submit.js';

const JSDOM = await loadJsdom(), skip = !JSDOM && 'jsdom is not installed';
const CONTROLS = {
  radio: '<fieldset><label><input type="radio" name="q" value="y">Yes</label><label><input type="radio" name="q" value="n">No</label></fieldset>',
  menu: '<select name="q"><option value="">Choose</option><option>Yes</option><option>No</option></select>',
  tick: '<input type="checkbox" name="q">',
  text: '<input type="text" name="q">',
};
const heldBy = async (kind, {answer = true, ours = true, stamp = ours, declares = 'held', change = false, mode = 'auto'} = {}) => {
  const window = openPage(JSDOM, `<form>${CONTROLS[kind]}<button type="submit">Send application</button></form>`, {url: 'https://jobs.example.test/apply'});
  Object.defineProperty(window, 'crypto', {value: webcrypto});
  window.TextEncoder = TextEncoder;
  const {document} = window, all = [...document.querySelectorAll('[name=q]')], el = all.at(-1), box = ['radio', 'checkbox'].includes(el.type);
  document.elementFromPoint = () => document.querySelector('button');
  all[0].dataset.jobadabraDeclares = declares;
  if (answer) { if (box) el.checked = true; else el.value = 'No'; }
  if (ours) el.setAttribute('data-jobadabra-filled', '');
  if (stamp) for (const each of all) each.dataset.jobadabraGave = box ? String(each.checked) : each.value;
  if (change) { if (el.type === 'radio') all[0].checked = true; else el.value = 'Yes'; }
  const {held, safe} = await window.eval(`(${submissionPage})`)('inspect', {control: 'Send application', mode});
  window.close();
  return [held.includes('declared_without_fact'), safe];
};

for (const kind of Object.keys(CONTROLS)) {
  test(`${kind}: our value on a declaration nothing states is never sent by itself`, {skip}, async () => {
    assert.deepEqual(await heldBy(kind), [true, false]);
    assert.deepEqual(await heldBy(kind, {stamp: false}), [true, false], 'a fill that left no stamp counts as ours');
  });
  test(`${kind}: the person's own answer, a stated one, an empty one, and a send the person presses are not stopped`, {skip}, async () => {
    for (const over of [{ours: false}, {declares: 'stated'}, {answer: false}, {mode: 'background'}, ...(kind === 'tick' ? [] : [{change: true}])]) assert.deepEqual((await heldBy(kind, over))[0], false, JSON.stringify(over));
  });
}
