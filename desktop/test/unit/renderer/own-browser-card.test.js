// Settings → Apply → "Jobadabra's browser" (renderer/pages/own-browser-card.js): what each state says and the one button it has.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot = new Proxy({platform: 'darwin'}, {get: (all, key) => all[key] || (async () => null)});
const {cardView} = await import('../../../renderer/pages/own-browser-card.js');

const MB = 1048576;
const said = event => { const {label, detail, action, button} = cardView(event); return [label, detail, action, button]; };

test('not there: says so with its size, and Download', () => {
  for (const step of ['none', 'cancelled']) assert.deepEqual(said({step}), ['Not downloaded', 'About 200 MB, only once', 'start', 'Download']);
});

test('downloading: the share, the size, the bar and Cancel', () => {
  const event = {step: 'download', bytes: 84 * MB, total: 200 * MB, started: Date.now()};
  assert.deepEqual(said(event), ['Downloading 42%', '84 of 200 MB', 'cancel', 'Cancel']);
  assert.equal(cardView(event).share, 0.42);
  assert.equal(said({step: 'checking'})[0], 'Downloading');
  assert.equal(said({step: 'unpack'})[0], 'Unpacking');
});

test('there: its size and Re-download; failed: the reason and Try again', () => {
  assert.deepEqual(said({step: 'ready', size: 412 * MB}), ['Ready', '412 MB on this computer', 'again', 'Re-download']);
  assert.equal(cardView({step: 'ready'}).share, undefined);
  assert.deepEqual(said({step: 'failed', error: 'The browser could not be downloaded.'}), ["Jobadabra's browser could not be downloaded", 'The browser could not be downloaded.', 'start', 'Try again']);
});
