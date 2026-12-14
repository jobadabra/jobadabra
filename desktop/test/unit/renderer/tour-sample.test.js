// Guard: data — the tour's sample job (renderer/pages/tour-sample.js) is a drawing: without this, a made-up job could be saved, counted, tailored or sent as the person's own (owner, 12 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';

class Node_ {
  constructor(tag = '') { this.tag = tag; this.kids = []; this.dataset = {}; this.style = {setProperty() {}}; this.classes = new Set(); this.attrs = {};
    this.classList = {add: (...names) => names.forEach(name => this.classes.add(name)), remove: name => this.classes.delete(name), toggle: (name, on) => (on ? this.classes.add(name) : this.classes.delete(name)), contains: name => this.classes.has(name)}; }
  append(...nodes) { this.kids.push(...nodes); }
  prepend(...nodes) { this.kids.unshift(...nodes); }
  replaceChildren(...nodes) { this.kids = nodes; }
  replaceWith() {}
  setAttribute(name, value) { this.attrs[name] = value; }
  getAttribute(name) { return this.attrs[name] ?? null; }
  addEventListener() {}
  querySelector(tag) { for (const kid of this.kids) { if (kid.tag === tag) return kid; const found = kid.querySelector?.(tag); if (found) return found; } return null; }
  get childNodes() { return this.kids; }
  get text() { return [this.textContent || '', ...this.kids.map(kid => (typeof kid === 'string' ? kid : kid.text ?? kid.textContent ?? ''))].join(' '); }
}
globalThis.Node = Node_;
globalThis.document = {createElement: tag => new Node_(tag), createElementNS: (_, tag) => new Node_(tag), createTextNode: text => Object.assign(new Node_('#text'), {textContent: text}), addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: new Node_('html'), body: new Node_('body')};
const asked = [];
const refuse = what => new Proxy({}, {get: (_, name) => { if (name === 'platform') return 'darwin'; asked.push(`${what}.${String(name)}`); return () => Promise.resolve(null); }});
globalThis.window = {pilot: refuse('pilot'), localStorage: refuse('localStorage'), matchMedia: () => ({matches: false, addEventListener() {}}), addEventListener() {}};
globalThis.localStorage = globalThis.window.localStorage;
const {showSample, showSampleRow} = await import('../../../renderer/pages/tour-sample.js');
const {shared} = await import('../../../renderer/pages/shared.js');

test('the sample shows Tailor CV and the letter, asks the app nothing, joins no list, cannot be pressed, and leaves nothing behind', () => {
  asked.length = 0;
  const jobs = [{url: 'https://example.com/real'}];
  shared.allJobs = jobs;
  const layer = Object.assign(new Node_('div'), {hidden: true}), panel = new Node_('aside');
  const drop = showSample(layer, panel);
  assert.equal(layer.hidden, false);
  assert.match(panel.text, /Sample/, 'marked as a sample');
  assert.match(panel.text, /Tailor/);
  assert.match(panel.text, /Dear hiring team/);
  assert.equal(panel.inert, true, 'no button in it can be pressed, Tailor CV too');
  assert.deepEqual(asked, [], 'nothing is read, saved or sent');
  assert.equal(shared.allJobs, jobs);
  assert.deepEqual(shared.allJobs, [{url: 'https://example.com/real'}], 'the job count stays');
  drop();
  assert.deepEqual([layer.hidden, panel.inert, panel.kids.length], [true, false, 0]);
  panel.replaceChildren(new Node_('p'));
  drop();
  assert.equal(panel.kids.length, 1, 'a second call never clears a real job opened since');
});

// Why (owner, 13 Dec 2026: "Let's make sure to include the 3 dots options menu of each job in the tour"; 14 Dec 2026: "Let's leave only the dots"): the row is drawn with its ⋯ button and that menu open, so no word is looked for on the button and no real job's menu ever opens.
test('the sample row shows its ⋯ button with the menu open, asks the app nothing, cannot be pressed, and leaves nothing behind', () => {
  asked.length = 0;
  shared.allJobs = [{url: 'https://example.com/real'}];
  const placed = [], list = {before: node => placed.push(node)};
  const drop = showSampleRow(list);
  const [row] = placed;
  assert.equal(placed.length, 1);
  for (const words of [/Sample/, /New/, /Apply to this job with/, /Tailor CV/, /Re-score/, /Save/, /Dismiss/]) assert.match(row.text, words);
  assert.equal(row.inert, true, 'no line of it can be pressed');
  assert.deepEqual(asked, [], 'nothing is read, saved or sent');
  assert.deepEqual(shared.allJobs, [{url: 'https://example.com/real'}]);
  let removed = 0;
  row.remove = () => { removed += 1; };
  drop();
  assert.equal(removed, 1);
});
