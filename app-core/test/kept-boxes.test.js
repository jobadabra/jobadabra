// Guard: safety — a box the person ticked or cleared stands the same on a form the app reopened only when its words are exactly the same; any change is asked again, and the app ticks none by itself.
// Why (20 Dec 2026, coordinator 27): ticks were not in the kept copy at all, so the person ticked every agreement again after a restart.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {loadJsdom, openPage} from './helpers/page.js';
import {boxesProven, keptBoxes, provenBoxes} from '../../desktop/lib/kept-boxes.js';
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

// Coordinator 27, 21 Dec 2026: Full automation could send a form with a newsletter box ticked that the person had cleared, when the site had changed the box's words since.
const NEWS = 'Send me the newsletter.', REWORDED = 'Send me news and offers from partners.';
const after = async (kept, window, byPerson = false) => { const page = await read(window), boxes = keptBoxes(kept.boxes, page, {byPerson}); return {boxes, proven: provenBoxes(kept.proven, boxes, page)}; };
// A click as the person makes it (true), or as a script does (false).
const press = (window, person) => { const event = new window.MouseEvent('click', {bubbles: true, cancelable: true, composed: true}); event.__jpTrusted = person; at(window, 'news').dispatchEvent(event); };
const clearedOnce = async () => {
  const first = open(box('news', NEWS, 'checked'));
  at(first, 'news').click();
  const kept = await after({boxes: [], proven: []}, first, true);
  assert.deepEqual([kept.boxes.map(each => each.checked), boxesProven(kept)], [[false], true]);
  return {boxes: kept.boxes, proven: []};   // opened again: nothing is in the new page yet (kept-forms.js unprove)
};

test('a box the person cleared whose words changed is never sent by itself, whoever ticked it and also after they had the form', {skip}, async () => {
  const kept = await clearedOnce();
  assert.equal(boxesProven(kept), false, 'opened again and not read yet');
  const setting = window => { Object.assign(at(window, 'news').dataset, {jobadabraCategory: 'legal', jobadabraConsentReading: 'agreement'}); assert.equal(window.__jobadabraFillKit.tickConsents().length, 1); };
  for (const [what, html, ticks] of [['ticked by the site', box('news', REWORDED, 'checked')], ['ticked by the Consent setting', box('news', REWORDED), setting], ['left empty', box('news', REWORDED)],
    ['with another id too', box('offers', REWORDED, 'checked')]]) {
    const again = open(html);
    await fill(again, {keptBoxes: kept.boxes});
    ticks?.(again);
    const run = await after(kept, again), held = await after(run, again, true), sent = await after(held, again);
    for (const [when, one] of [['the run', run], ['held for the person', held], ['before Submit', sent]]) assert.equal(boxesProven(one), false, `${what}: ${when}`);
    assert.deepEqual(sent.boxes.find(each => each.key === 'news' && !each.checked)?.words, kept.boxes[0].words, `${what}: their no stands`);
  }
});

test('a cleared box with the same words is put back and the form goes on by itself; a reworded one does once they clear it again', {skip}, async () => {
  const kept = await clearedOnce(), same = open(box('news', NEWS, 'checked')), changed = open(box('news', REWORDED, 'checked'));
  await fill(same, {keptBoxes: kept.boxes});
  assert.equal(at(same, 'news').checked, false);
  const back = await after(kept, same);
  assert.equal(boxesProven(back), true);
  assert.equal(boxesProven(await after(back, open('<input id="name">'))), true, 'the next step no longer shows it');
  at(same, 'news').click();
  assert.equal(boxesProven(await after(back, same)), false, 'ticked by anything but them');
  const theirs = await after(back, same, true);
  assert.deepEqual([theirs.boxes.map(each => each.checked), boxesProven(theirs)], [[true], true], 'ticked by them');
  await fill(changed, {keptBoxes: kept.boxes});
  press(changed, true);
  assert.equal(boxesProven(await after(kept, changed, true)), true);
});

// Codex on #5049, 21 Dec 2026: a reworded box that came back empty could not be answered: ticking it and clearing it again left no trace, so the job waited for good.
test('a reworded box is answered by the person\'s own click, ticked or cleared again; a click of a script answers nothing', {skip}, async () => {
  const kept = await clearedOnce();
  for (const [what, person, times, ticked, answered] of [['ticked and cleared again', true, 2, false, true], ['ticked', true, 1, true, true], ['ticked and cleared by a script', false, 2, false, false], ['ticked by a script', false, 1, true, false]]) {
    const window = open(box('news', REWORDED));
    await fill(window, {keptBoxes: kept.boxes});
    const run = await after(kept, window);
    for (let time = 0; time < times; time++) press(window, person);
    const held = await after(run, window, true);
    assert.deepEqual([at(window, 'news').checked, boxesProven(held)], [ticked, answered], what);
    if (answered) assert.deepEqual(held.boxes.map(each => [each.words.includes(REWORDED), each.checked]), [[true, ticked]], `${what}: their new answer is kept`);
  }
  const own = open(box('news', REWORDED, 'checked'));   // ticked in the page's own source, then cleared by its script (Claude review on #5049)
  press(own, false);
  assert.deepEqual([at(own, 'news').checked, boxesProven(await after(kept, own, true))], [false, false], 'cleared by the page itself');
  const window = open(box('news', REWORDED));
  press(window, true); press(window, true); at(window, 'news').click();
  assert.equal(boxesProven(await after(kept, window, true)), false, 'ticked by the page after their click');
});
