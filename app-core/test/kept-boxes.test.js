// Guard: safety — a box the person ticked or cleared stands the same on a form the app reopened only when its words are exactly the same; any change is asked again, and the app ticks none by itself.
// Why (20 Dec 2026, coordinator 27): ticks were not in the kept copy at all, so the person ticked every agreement again after a restart.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadJsdom, openPage} from './helpers/page.js';
import {keptBoxes} from '../../desktop/lib/kept-boxes.js';
import {handoffOf} from '../../desktop/ready-fill/live.mjs';

const JSDOM = await loadJsdom(), skip = JSDOM ? false : 'jsdom is not installed here';
const box = (id, words, more = '') => `<div class="field"><label><input type="checkbox" id="${id}" ${more}> ${words}</label></div>`;
const TERMS = 'I have read the privacy notice and agree that my data is kept for 6 months.';
const open = html => openPage(JSDOM, `<form>${html}<button>Send</button></form>`);
const at = (window, id) => window.document.getElementById(id);
const read = async window => {
  const cdp = {send: async (method, {expression} = {}) => (method === 'Runtime.evaluate' ? {result: {value: JSON.parse(JSON.stringify(window.eval(expression)))}} : {cookies: []})};
  return (await handoffOf(cdp)).snapshot;
};
const fill = (window, resume, consents = false) => window.__jobadabraExtensionFill([], {}, resume, '', consents);

test('a ticked agreement comes back on the same form with the same words, and only there', {skip}, async () => {
  const first = open(box('terms', TERMS) + box('news', 'Send me news.'));
  at(first, 'terms').click();
  const boxes = keptBoxes([], await read(first));
  assert.deepEqual(boxes.map(each => [each.key, each.checked]), [['terms', true]], 'an untouched box is not kept');
  for (const [why, html, ticked] of [['the same form', box('terms', TERMS), true], ['a longer time', box('terms', TERMS.replace('6', '24')), false],
    ['the words on another box', box('other', TERMS), false], ['two boxes answer to it', box('terms', TERMS) + box('terms', TERMS), false]]) {
    const again = open(html);
    await fill(again, {keptBoxes: boxes});
    assert.equal(again.document.querySelector('input[type=checkbox]').checked, ticked, why);
    const plain = open(html);
    await fill(plain, {});
    assert.equal(plain.document.querySelector('input[type=checkbox]').checked, false, `${why}: nothing kept, nothing ticked`);
  }
});

test('what the person does after the form came back is never undone by a later pass', {skip}, async () => {
  const window = open(box('terms', TERMS)), boxes = keptBoxes([], {boxes: [{key: 'terms', value: 'on', words: window.__jobadabraFillKit.boxWords(at(window, 'terms')), checked: true}], seen: ['terms']});
  await fill(window, {keptBoxes: boxes});
  at(window, 'terms').click();
  await fill(window, {keptBoxes: boxes}, true);
  assert.equal(at(window, 'terms').checked, false);
});

test('a tick the Consent setting made is not kept as the person\'s; one they cleared stays cleared with the setting on', {skip}, async () => {
  const read1 = html => { const window = open(html); Object.assign(at(window, 'terms').dataset, {jobadabraCategory: 'legal', jobadabraConsentReading: 'agreement'}); return window; };
  const first = read1(box('terms', TERMS));
  assert.equal(first.__jobadabraFillKit.tickConsents().length, 1);
  assert.deepEqual(keptBoxes([], await read(first)), []);
  at(first, 'terms').click();
  const cleared = keptBoxes([], await read(first));
  assert.deepEqual(cleared.map(each => [each.key, each.checked]), [['terms', false]]);
  const again = read1(box('terms', TERMS));
  assert.equal(again.__jobadabraFillKit.putBackBoxes(cleared), 1);
  assert.deepEqual(keptBoxes(cleared, await read(again)).map(each => [each.key, each.checked]), [['terms', false]], 'still cleared at the next read, so a second reopening knows it too (Codex on #4984)');
  assert.equal(again.__jobadabraFillKit.tickConsents().length, 0);
  assert.equal(at(again, 'terms').checked, false);
});

test('boxes add up across steps; a box read again without their hand is let go; words too long to prove are not kept', () => {
  const one = {key: 'a', value: 'on', words: 'A', checked: true};
  const kept = keptBoxes([], {boxes: [one], seen: ['a']});
  assert.deepEqual(keptBoxes(kept, {boxes: [{...one, key: 'b'}], seen: ['b']}).map(each => each.key), ['a', 'b']);
  assert.deepEqual(keptBoxes(kept, {boxes: [], seen: ['a']}, {byPerson: true}), []);
  assert.deepEqual(keptBoxes(kept, {boxes: [], seen: ['a']}).map(each => each.key), ['a'], 'a fill that has not put it back yet takes nothing away');
  assert.deepEqual(keptBoxes(kept, {}), kept, 'a read with no boxes says nothing');
  assert.deepEqual(keptBoxes([], {boxes: [{...one, words: 'x'.repeat(8001)}], seen: ['a']}), []);
});
