// Settings' Ready to send and Apply for me rows while Jobadabra's browser is missing (renderer/pages/schedule-browser.js): never a plain "On", one button that downloads it there.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setLocale} from '../../../i18n/index.js';
import {browserRow} from '../../../renderer/pages/schedule-browser.js';

const MB = 1048576;

test('a row that can run, or a window main has not answered yet, says nothing about the browser', () => {
  assert.equal(browserRow({step: 'ready'}), null);
  assert.equal(browserRow(null), null);
});

test('missing: what it needs, the size, Download; downloading: the share and Cancel; stopped or failed: Try again', () => {
  assert.deepEqual(browserRow({step: 'none'}), {label: "Needs Jobadabra's browser", detail: 'About 200 MB, only once', action: 'start', button: 'Download'});
  const now = browserRow({step: 'download', bytes: 86 * MB, total: 200 * MB, started: 1});
  assert.deepEqual([now.label, now.detail, now.action, now.button], ["Getting Jobadabra's browser", '43% · 86 of 200 MB', 'cancel', 'Cancel']);
  for (const step of ['checking', 'unpack']) assert.equal(browserRow({step}).action, 'cancel', step);
  for (const step of ['cancelled', 'failed']) assert.deepEqual([browserRow({step}).action, browserRow({step}).button], ['start', 'Try again'], step);
});

test('every language has its own words', () => {
  const said = ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru'].map(locale => { setLocale(locale); return browserRow({step: 'none'}).label; });
  setLocale('en');
  assert.equal(new Set(said).size, 7);
});
