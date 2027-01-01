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
  globalThis.chrome.storage.local = store({backgroundOwner: 'o', workerUrl: 'http://127.0.0.1:1', token: 't'});
  globalThis.chrome.storage.session = store({});
  const asked = [], real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { asked.push(JSON.parse(init?.body || '{}').type); return new Response('{}'); };
  try {
    const { tellRefused } = await import('../../extension/person-press.js');
    await tellRefused({ id: 7, url: 'https://jobs.example.test/a' }, 5000);
    assert.deepEqual(asked.filter(Boolean), ['submit-refused']);
  } finally { globalThis.fetch = real; }
});
