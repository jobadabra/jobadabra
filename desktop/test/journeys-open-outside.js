// Sentry JOBADABRA-APP-6P (0.9.63, Windows), registered by journeys.test.js: a link the app opens in the person's browser (lib/main-window.js, its links and openNotion) on a PC where Windows
// finds no program for the address. Before: shell.openExternal's rejection ("Failed to open: … (0x2)") was left unhandled, a crash of the main process, and the press did nothing.
// Now the press answers false, the app log says why (scheme and host only), and nothing is left unhandled; a link with no scheme opens as https://.
import assert from 'node:assert/strict';
import os from 'node:os';
import {test} from 'node:test';
import {createMainWindow} from '../lib/main-window.js';

test('scenario: opening a job on a Windows PC with no program for the address is a logged false, never a crash', async () => {
  const opened = [], unhandled = [];
  const shell = {openExternal: async url => {
    if (url.includes('no-handler')) throw new Error('Failed to open: The system cannot find the file specified. (0x2)');
    opened.push(url);
  }};
  const windows = createMainWindow({BrowserWindow: class {}, DEMO: true, HIDDEN: true, app: {}, dialog: {}, here: os.tmpdir(), nativeTheme: {}, shell, getWindow: () => null, setWindow: () => {}});
  const watch = reason => unhandled.push(reason);
  process.on('unhandledRejection', watch);
  try {
    assert.equal(await windows.openNotion('https://no-handler.example.test/jobs/1'), false, 'the link answers false');
    assert.equal(await windows.openNotion('jobs.example.test/apply/2'), true, 'a link with no scheme opens as https://');
    await new Promise(setImmediate);
  } finally { process.off('unhandledRejection', watch); }
  assert.deepEqual(unhandled, [], 'no crash of the main process');
  assert.deepEqual(opened, ['https://jobs.example.test/apply/2']);
});
