// Guard: safety — one press in Chrome has one name (extension/person-press.js): without it the page's refusal would settle only half of a press, or another one.
import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.chrome ||= { storage: { session: {}, local: {} }, runtime: {}, tabs: {} };
const { firstPress } = await import('../../extension/person-press.js');

test('the click and the submit event of one press carry one name; a later press, or another tab, has its own', () => {
  assert.deepEqual([firstPress(1, 1000), firstPress(1, 1040), firstPress(2, 1050), firstPress(1, 2500)], [1000, 1000, 1050, 2500]);
});

// Why (1 Jan 2027): the app holds a click in its live view, so a refusal in the hidden browser's tab must reach it; the press itself stays with that tab's own watcher.
test('a hidden tab tells a refused press, and not the press', async () => {
  const store = held => ({get: async () => held, set: async () => {}, remove: async () => {}});
  const {local, session} = globalThis.chrome.storage;
  globalThis.chrome.storage.local = store({backgroundOwner: 'o', workerUrl: 'http://127.0.0.1:1', token: 't'});
  globalThis.chrome.storage.session = store({});
  const asked = [], real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { asked.push(JSON.parse(init?.body || '{}').type); return new Response('{}'); };
  try {
    const { tellRefused } = await import('../../extension/person-press.js');
    await tellRefused({ id: 7, url: 'https://jobs.example.test/a' }, 5000);
    assert.deepEqual(asked.filter(Boolean), ['submit-refused']);
  } finally { globalThis.fetch = real; Object.assign(globalThis.chrome.storage, {local, session}); }
});

// Why (1 Jan 2027): the app notes a press at the page's click; a worker that heard of it seconds later must still name that moment, or a real refusal matches nothing.
test('a press is named by the page\'s click, not by when the worker heard of it', async () => {
  const held = { 'submit:7': { at: 8000, clickedAt: 5000 } }, had = globalThis.chrome.storage.session;
  globalThis.chrome.storage.session = { get: async key => (key in held ? { [key]: held[key] } : {}) };
  try {
    const { clickMoment } = await import('../../extension/person-press.js');
    assert.deepEqual([await clickMoment(7, 8000), await clickMoment(7, 9000), await clickMoment(8, 8000)], [5000, 9000, 8000]);
  } finally { globalThis.chrome.storage.session = had; }
});
