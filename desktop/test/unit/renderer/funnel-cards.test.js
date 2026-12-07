// Reports → Funnel's two funnel cards and Focus's leftovers (renderer/pages/funnel-cards.js): the funnels moved from Focus to Reports (owner, 8 Dec 2026),
// Focus keeps one line in Today's progress and the advice as one Suggestions item.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

class FakeNode {
  constructor(tag) { Object.assign(this, {tag, children: [], listeners: {}, style: {}, className: '', textContent: '', title: ''}); }
  append(...nodes) { this.children.push(...nodes); }
  setAttribute(name, value) { this[name] = value; }
  addEventListener(kind, run) { this.listeners[kind] = run; }
  get classList() { const self = this; return {add: name => { self.className = `${self.className} ${name}`.trim(); }, toggle: (name, on) => { if (on) self.className = `${self.className} ${name}`.trim(); }}; }
  text() { return this.textContent + this.children.map(child => child.text?.() ?? '').join(''); }
}
globalThis.Node = FakeNode;
globalThis.document = {createElement: tag => new FakeNode(tag), createElementNS: (_, tag) => new FakeNode(tag), createTextNode: text => Object.assign(new FakeNode('#text'), {textContent: text}),
  body: new FakeNode('body'), addEventListener() {}, querySelector: () => null};
globalThis.window ??= {addEventListener() {}};
const {funnelCards, funnelEntries, funnelLine} = await import('../../../renderer/pages/funnel-cards.js');

const FUNNEL = {steps: [
  {step: '📝 Prepared', reached: 53, urls: []}, {step: '📨 Applied', reached: 16, urls: ['a']}, {step: '💬 Human reply', reached: 0, urls: []},
  {step: '📞 Screening', reached: 0, urls: []}, {step: '🧑‍💻 Interviews', reached: 0, urls: []}],
  improve: {step: '💬 Human reply', advice: 'Few humans answer.'},
  inbound: {contacted: 11, steps: [{step: '📥 Contacted you', reached: 11, urls: ['x']}, {step: '📞 Screening', reached: 8, urls: []},
    {step: '🧑‍💻 Interviews', reached: 2, urls: []}, {step: '🏆 Offers', reached: 0, urls: []}]}};

test('Reports draws both funnels as cards: the application funnel, then the inbound one', () => {
  const cards = funnelCards(FUNNEL, () => {});
  assert.equal(cards.length, 2);
  assert.match(cards[0].text(), /Application funnel/);
  assert.match(cards[0].text(), /16/);
  assert.match(cards[1].text(), /Inbound funnel/);
  assert.deepEqual(funnelCards({steps: []}, () => {}), []);
});

test('Focus keeps one funnel line in Today\'s progress: applied and human replies', () => {
  assert.deepEqual(funnelLine(FUNNEL), {applied: 16, replies: 0});
  assert.equal(funnelLine({steps: []}), null);
});

test('the funnel advice is one Suggestions item on Focus, out of the Jobs bar, with a button to Reports → Funnel', () => {
  const [entry] = funnelEntries(FUNNEL);
  assert.equal(entry.kind, 'funnel');
  assert.equal(entry.topic, 'results');   // not a Jobs topic (suggestions.js JOBS_TOPICS)
  assert.match(entry.title, /Human reply/);
  assert.equal(entry.detail, 'Few humans answer.');
  assert.equal(entry.actions[0].do, 'open_funnel');
  assert.deepEqual(entry.answers, ['Not now']);   // Not now hides it (entryRow's More menu)
  assert.deepEqual(funnelEntries({steps: FUNNEL.steps}), []);
});

test('Focus no longer draws the funnel cards; Reports → Funnel does', () => {
  const html = readFileSync(new URL('../../../renderer/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /id="focus-funnel"|id="focus-inbound"/);
  assert.match(html, /id="focus-funnel-line"/);
  const reports = readFileSync(new URL('../../../renderer/pages/reports.js', import.meta.url), 'utf8');
  assert.match(reports, /funnelCards\(funnel,/);
});
