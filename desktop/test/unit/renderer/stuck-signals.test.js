// Where a person gets stuck (renderer/stuck-signals.js, usage-signals.js, lib/analytics.js usageEvent): presses that did nothing or were repeated, and empty ⌘K searches, as fixed names and counts.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EVENTS, USE_SIGNALS, cleanProps, stepsOnly, usageEvent} from '../../../lib/analytics.js';
import {SETTLE_MS, createStuck, pressed, spotOf} from '../../../renderer/stuck-signals.js';
import {createUsage, usage as windowUsage} from '../../../renderer/usage-signals.js';
import {openPalette} from '../../../renderer/palette.js';
import {install} from '../../tiny-dom.js';

function world(t) {
  t.mock.timers.enable({apis: ['setTimeout']});
  const sent = [], stuck = createStuck({send: story => sent.push(story)});
  return {sent, stuck, press: (over = {}) => stuck.press({control: 'job-panel', part: 'kit-go', x: 100, y: 100, ...over}), wait: ms => t.mock.timers.tick(ms)};
}

test('a press after which nothing changes for a second is told once, with how often it was pressed', t => {
  const {sent, press, wait} = world(t);
  press(); wait(SETTLE_MS - 1);
  assert.deepEqual(sent, [], 'not yet: the page may still answer');
  press(); wait(SETTLE_MS);
  assert.deepEqual(sent, [{control: 'job-panel', part: 'kit-go', presses: 2, changed: false}]);
  wait(10_000);
  assert.equal(sent.length, 1);
});

test('a press that worked says nothing; the same button three times in a row is told even when the page changed', t => {
  const {sent, stuck, press, wait} = world(t);
  press(); stuck.changed(); wait(SETTLE_MS);
  press(); stuck.changed(); press(); wait(SETTLE_MS);
  assert.deepEqual(sent, []);
  for (let i = 0; i < 3; i++) { press({x: 100 + i}); stuck.changed(); wait(400); }
  wait(SETTLE_MS);
  assert.deepEqual(sent, [{control: 'job-panel', part: 'kit-go', presses: 3, changed: true}]);
});

test('three quick presses on three buttons, or on three rows of one list, are not one button pressed again and again', t => {
  const {sent, stuck, press, wait} = world(t);
  for (const over of [{part: 'a'}, {part: 'b'}, {part: 'c'}, {y: 200}, {y: 300}, {y: 400}]) { press(over); stuck.changed(); wait(200); }
  wait(SETTLE_MS);
  assert.deepEqual(sent, []);
});

test('Enter on three rows of one list is three presses, not one button pressed again and again', t => {
  const {sent, stuck, press, wait} = world(t), row = top => ({detail: 0, clientX: 0, clientY: 0, target: {getBoundingClientRect: () => ({left: 10, top, width: 80, height: 20})}});
  for (const top of [100, 140, 180]) { press(spotOf(row(top))); stuck.changed(); wait(200); }
  wait(SETTLE_MS);
  assert.deepEqual(sent, []);
  for (let i = 0; i < 3; i++) press(spotOf(row(100)));
  wait(SETTLE_MS);
  assert.equal(sent[0]?.presses, 3, 'the same row three times is');
  assert.deepEqual(spotOf({detail: 1, clientX: 7, clientY: 9}), {x: 7, y: 9});
});

test('⌘K: closing after a search that found nothing is told once; a found command, one letter or no search is not', t => {
  install();
  let told = 0; t.mock.method(windowUsage, 'paletteEmpty', () => { told += 1; });
  const search = (...typed) => {
    openPalette([{group: 'Actions', label: 'Find jobs', hint: '', keywords: '', run: () => {}}]);
    const dialog = globalThis.document.body.children.at(-1), input = dialog.children[0], before = told;
    for (const value of typed) { input.value = value; input.dispatch('input'); }
    dialog.dispatch('close');
    return told - before;
  };
  const create = globalThis.document.createElement.bind(globalThis.document);
  globalThis.document.createElement = tag => Object.assign(create(tag), {showModal() {}, close() {}, focus() {}, scrollIntoView() {}});
  assert.equal(search('zzqx'), 1);
  assert.equal(search('zzqx', ''), 1, 'cleared before closing');
  assert.equal(search('zzqx', 'find'), 0, 'found in the end');
  assert.equal(search('q'), 0); assert.equal(search(), 0);
});

test('only a real button is named, by its id or first class: never its text, a typing field or the tab already open', () => {
  const el = (attrs = {}, {parent = null, skip = false, button = true} = {}) => {
    const node = {id: attrs.id || '', getAttribute: name => attrs[name], parentElement: parent};
    node.closest = selector => selector.startsWith('button') ? (button ? node : null) : skip && selector.includes(':disabled') ? node : null;
    return node;
  };
  const panel = el({id: 'job-panel'});
  assert.deepEqual(pressed(el({class: 'kit-go primary'}, {parent: panel})), {control: 'job-panel', part: 'kit-go'});
  assert.deepEqual(pressed(el({id: 'run-search', class: 'primary'}, {parent: panel})), {control: 'run-search', part: 'run-search'});
  assert.deepEqual(pressed(el({class: 'Ada@example.com'}, {parent: panel})), {control: 'job-panel', part: 'button'}, 'a value not in the fixed shape is not sent');
  assert.equal(pressed(el({class: 'x'})), null, 'no named place: nothing to act on');
  assert.equal(pressed(el({class: 'x'}, {parent: panel, skip: true})), null);
  assert.equal(pressed(el({}, {parent: panel, button: false})), null, 'a click on plain text is not a press');
});

test('the main side sends only the fixed shapes, and keeps them out of the crash trail', () => {
  const story = {control: 'job-panel', part: 'kit-go', presses: 4, changed: false}, sent = [];
  const usage = createUsage({send: payload => sent.push(payload)});
  usage.stuck(story); usage.paletteEmpty();
  assert.deepEqual(sent, [], 'no screen is open yet');
  usage.viewChanged('jobs'); usage.stuck(story); usage.paletteEmpty();
  assert.deepEqual(sent.map(usageEvent), [{name: 'ui_stuck', props: {page: 'jobs', ...story}}, {name: 'palette_empty', props: {page: 'jobs'}}]);
  for (const {name, props} of sent.map(usageEvent)) {
    assert.deepEqual(cleanProps(props), props, name);
    assert.ok(EVENTS.includes(name) && USE_SIGNALS.includes(name), name);
  }
  const trail = [], note = stepsOnly(event => trail.push(event));
  for (const event of [...USE_SIGNALS, 'search_done']) note(event, {});
  assert.deepEqual(trail, ['search_done']);
  assert.deepEqual(usageEvent({kind: 'palette_empty', page: 'jobs', query: 'acme salary'}).props, {page: 'jobs'}, 'what was typed never goes');
  for (const bad of [{part: 'Ada CV'}, {part: undefined}, {presses: 0}, {presses: 51}, {changed: 'no'}, {page: 'private'}]) assert.equal(usageEvent({kind: 'ui_stuck', page: 'jobs', ...story, ...bad}), null, JSON.stringify(bad));
});
