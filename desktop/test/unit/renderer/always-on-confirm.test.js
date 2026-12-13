// The question after Always on turned on (pages/always-on-confirm.js; owner, 13 Dec 2026): what Confirm saves, and the follow-up entry of the one pop-up slot.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {messages} from '../../../i18n/catalogs/pages/always-on-confirm.js';
import {createPopupSlot} from '../../../renderer/popup-slot.js';

function world() {
  const timers = [], run = async () => { const due = timers.splice(0); for (const fn of due) await fn(); await new Promise(resolve => setImmediate(resolve)); };
  return {slot: createPopupSlot({setTimer: fn => timers.push(fn)}), timers, run};
}

test('a follow-up opens although the slot was used, waits for an open dialog, and nothing opens beside it', async () => {
  const {slot, timers, run} = world(), opened = [];
  slot.offer({id: 'always-on-missed', rank: 1, open: async () => { opened.push('missed'); return true; }});
  await run();
  let busy = true;
  slot.follow({id: 'confirm', open: async () => { if (busy) return false; opened.push('confirm'); return true; }});
  await run();
  assert.deepEqual(opened, ['missed'], 'another dialog is still open');
  busy = false; await run();
  assert.deepEqual([opened, timers.length], [['missed', 'confirm'], 0]);
});

test('an offer still waiting for its turn does not open over the follow-up', async () => {
  const {slot, run} = world(), opened = [];
  slot.offer({id: 'gmail', rank: 2, open: async () => { opened.push('gmail'); return true; }});
  slot.follow({id: 'confirm', open: async () => { opened.push('confirm'); return true; }});
  await run();
  assert.deepEqual(opened, ['confirm']);
});

test('every place that turns Always on on sends the one event; Resume does not', () => {
  const read = name => readFileSync(new URL(`../../../renderer/pages/${name}.js`, import.meta.url), 'utf8');
  for (const name of ['hosted', 'hosted-moment', 'focus-suggestions', 'connections']) assert.match(read(name), /new Event\('always-on-turned-on'\)/, name);
  assert.match(read('hosted'), /\$\('hosted-resume'\)\.addEventListener\('click', turnOn\)/);
});

test('the words: all 7 languages, the schedules are said to need the app open, and the person presses Submit after Ready to send', () => {
  const keys = Object.keys(messages.en);
  for (const [locale, words] of Object.entries(messages)) for (const key of keys) assert.ok(words[key], `${locale} ${key}`);
  assert.deepEqual(Object.keys(messages).sort(), ['de', 'en', 'es', 'fr', 'it', 'ro', 'ru']);
  assert.match(messages.en.where, /on this computer while the app is open/);
  assert.match(messages.en.readyNote, /upload your CV[\s\S]*You check each form and press Submit/);
});
