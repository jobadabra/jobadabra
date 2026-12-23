// Guard: release — Continue on a closed form says at once that it opens, in the drawer and on its row, and cannot be pressed twice, also when the drawer is drawn again meanwhile; a refusal gives the press back.
// Why (21 Dec 2026, seen live, A60): the drawer said "This form was closed" for ~13 s after the press, and only the one button element was off, so a redraw made it pressable. Owner, 21 Dec 2026, on the picture: "Yes, as shown (Recommended)".
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const doc = globalThis.document, find = doc.getElementById.bind(doc);
doc.getElementById = id => { const old = find(id); if (old) return old; const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; };
// What a redraw compares to keep or replace a button (pages/action-row.js drawActions).
Object.defineProperty(Object.getPrototypeOf(doc.createElement('div')), 'outerHTML', {get() { return JSON.stringify([this.tagName, this.className, this.textContent, !!this.disabled, this.getAttribute('aria-busy')]); }});
let answer = null, presses = 0;
const held = kept => ({id: kept ? 'kept' : 'empty', kind: 'form', url: 'https://jobs.example.test/held', title: 'Platform Engineer', company: 'Iris Cloud', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'app_closed', manualOverride: true, kept}});
globalThis.window.pilot = new Proxy({state: async () => ({settings: {}}), sessions: async () => [held(true)], sessionFillAgain: () => { presses++; return new Promise(resolve => { answer = resolve; }); }}, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive} = await import('../../../renderer/pages/session-live.js');
await import('../../quiet-menu.js');
const {fillAgainSession} = await import('../../../renderer/pages/session-actions.js');
const {rowOf} = await import('../../../renderer/pages/needs-list.js');
const {asReopening, reopening} = await import('../../../renderer/reopening.js');
const {markSending, sending} = await import('../../../renderer/ready-sending.js');

const buttons = () => [...doc.getElementById('ss-actions').querySelectorAll('button')], title = () => doc.getElementById('ss-next-title').textContent;
const press = () => { const [button] = buttons(); if (button && !button.disabled) button.run({currentTarget: button}); };   // as a browser does: a button that is off hears nothing
const row = item => rowOf({key: item.id, step: ['Continue', item.background.kept ? {} : {fresh: true}], title: item.title, company: item.company, logo: doc.createElement('span'), press: async () => {}}, () => {});
const said = node => [node.querySelector('.step-mark .chip-value')?.textContent || '', node.querySelector('button').disabled];

test('from the press on, every redraw says it is reopening with no Continue to press; once the app answers, the drawer is as its state says', async t => {
  t.after(closeLive);
  const item = held(true), on = {again: () => fillAgainSession(item)}, draw = () => renderLive(item, on);
  draw();
  assert.deepEqual([title(), buttons().map(button => [button.textContent, button.disabled])], ['This form was closed', [['Continue', false]]], 'positive control: before the press');
  assert.equal(said(row(item))[1], false);
  press();
  await Promise.resolve();
  for (let redraw = 0; redraw < 3; redraw++) {
    draw();
    assert.deepEqual([title(), buttons().map(button => button.textContent)], ['Reopening your filled form', []], 'the band says it; no button stands in for Continue (owner\'s pictures, 21 Dec 2026)');
    assert.deepEqual(said(row(item)), ['Reopening…', true], 'its row says so too, where it is');
    press();
  }
  assert.equal(presses, 1);
  answer({ok: false});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reopening(item.id), false);
  draw();
  assert.deepEqual([title(), buttons().map(button => [button.textContent, button.disabled])], ['This form was closed', [['Continue', false]]], 'refused: it can be pressed again');
  assert.equal(said(row(item))[1], false);
});

test('a form with nothing kept says it is starting, never that answers come back; an item not pressed is left as it is', async () => {
  const item = held(false);
  renderLive(item, {again: () => fillAgainSession(item)});
  const [button] = buttons();
  assert.equal(button.textContent, 'Continue');
  const done = button.run({currentTarget: button});
  assert.equal(asReopening(item).background.restored, false);
  renderLive(item, {});
  assert.equal(title(), 'Starting…');
  assert.deepEqual(said(row(item)), ['Starting…', true]);
  const other = held(true);
  assert.equal(asReopening(other), other);
  answer({ok: false});
  await done;
  closeLive();
});

// Why (21 Dec 2026): the application keeps its id when it goes on, so a Submit pressed under two minutes before still said Sending…, with the new form's Submit off.
test('an application that goes on no longer says Sending… for an earlier press; a refused Continue changes nothing', async () => {
  const item = held(true);
  for (const [ok, still] of [[false, true], [true, false]]) {
    markSending(item.id);
    const done = fillAgainSession(item);
    answer({ok, sessions: [item.id]});
    await done;
    assert.equal(sending(item.id), still, `ok ${ok}`);
  }
});
