// Settings → Gmail while Connect Gmail waits for the browser (renderer/pages/gmail-imap.js; #4601): "Open the page again" shows only while waiting and starts over, and an
// answer of the page it replaced never redraws the card. The real page module on a small stand-in for the document; the app's answers are resolved by hand.
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {test} from 'node:test';

const pages = new URL('../../../renderer/pages/', import.meta.url).href;
const stubs = {
  'core.js': 'export const $ = id => globalThis.__gmailCard.$(id); export const message = (id, text, tone) => Object.assign($(id), {textContent: text, tone});',
  'gmail-offer.js': 'export const setGmailConnected = () => {};',
};
registerHooks({load(url, context, next) {
  const name = url.startsWith(pages) ? url.slice(pages.length) : '';
  return stubs[name] ? {format: 'module', shortCircuit: true, source: stubs[name]} : next(url, context);
}});

const elements = new Map();
const element = () => ({hidden: false, textContent: '', className: '', value: '', dataset: {}, listeners: {}, classList: {toggle() {}}, setAttribute() {}, replaceChildren() {},
  addEventListener(name, run) { this.listeners[name] = run; }, click() { return this.listeners.click?.({target: this}); }});
const $ = id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
const waits = [];
let connected = false;
globalThis.__gmailCard = {$};
globalThis.window = {pilot: {
  gmailStatus: async () => ({connected, email: connected ? 'sam@example.com' : '', via: 'truto'}),
  gmailConnect: () => new Promise(resolve => { waits.push(resolve); }),
  gmailConnectCancel: async () => { waits.at(-1)({ok: false, code: 'cancelled'}); return {ok: true}; },
}};
const {bindGmail, showGmail} = await import('../../../renderer/pages/gmail-imap.js');
const settled = () => new Promise(resolve => { setImmediate(resolve); });
const card = () => ({connect: $('gmail-connect').textContent, again: !$('gmail-again').hidden, said: $('gmail-message').textContent});

bindGmail({wayOut: null, noteCheck: () => {}});

test('the button shows only while waiting; Cancel ends the wait', async () => {
  $('gmail-again').hidden = true;
  await showGmail();
  assert.deepEqual(card(), {connect: 'Connect Gmail', again: false, said: ''});
  $('gmail-connect').click();
  assert.equal(card().connect, 'Cancel');
  assert.equal(card().again, true);
  $('gmail-connect').click();
  await settled();
  assert.deepEqual(card(), {connect: 'Connect Gmail', again: false, said: 'Not connected.'});
});

test('Open the page again: the replaced page\'s answer is ignored, the newest one draws the card', async () => {
  waits.length = 0;
  $('gmail-connect').click();
  $('gmail-again').click();
  assert.equal(waits.length, 2, 'a second page is asked for');
  waits[0]({ok: false, code: 'cancelled'});   // the app ends the first wait when the second starts
  await settled();
  assert.equal(card().connect, 'Cancel', 'still waiting for the newest page');
  assert.equal(card().again, true);
  assert.match(card().said, /Finish in your browser/);
  connected = true;
  waits[1]({ok: true, email: 'sam@example.com'});
  await settled();
  assert.equal(card().again, false);
  assert.equal($('gmail-connect').hidden, true, 'connected: only Disconnect is left');
  assert.match(card().said, /Connected as sam@example\.com/);
});
