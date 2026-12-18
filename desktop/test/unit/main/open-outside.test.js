// Opening an address outside the app never crashes the main process (lib/open-outside.js).
// Why (Sentry JOBADABRA-APP-6P, 0.9.63 on Windows: "crash: Failed to open: The system cannot find the file specified. (0x2)"): shell.openExternal rejected and nobody caught it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {openOrThrow, openOutside, outsideAddress} from '../../../lib/open-outside.js';

const desktop = path.resolve(import.meta.dirname, '../../..');
// Electron's shell on Windows: an address with no program behind it rejects with the 0x2 words.
const windowsShell = opened => ({openExternal: async url => {
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) throw new Error('Failed to open: The system cannot find the file specified. (0x2)');
  opened.push(url);
}});

test('an address with no scheme is never handed to the shell as a file: a host gets https://, the rest are refused', () => {
  assert.equal(outsideAddress('www.example.test/jobs/1?ref=x'), 'https://www.example.test/jobs/1?ref=x');
  assert.equal(outsideAddress('jobs.example.test'), 'https://jobs.example.test');
  assert.equal(outsideAddress('jobs.example.test:8080/apply'), 'https://jobs.example.test:8080/apply', 'a host with a port is not a scheme');
  for (const kept of ['https://jobs.example.test/a', 'mailto:hr@example.test', 'ms-settings:appsfeatures', 'notion://www.notion.so/x']) assert.equal(outsideAddress(kept), kept);
  for (const refused of ['', '   ', null, undefined, 'about:blank', 'file:///C:/x.pdf', 'javascript:alert(1)', 'jobs/1', 'C:\\Users\\x\\cv.pdf']) assert.equal(outsideAddress(refused), '', String(refused));
});

test('a failure to open is logged and answered false, never an unhandled rejection; the log names only the scheme and host', async () => {
  const unhandled = [], logged = [], opened = [];
  const watch = reason => unhandled.push(reason);
  process.on('unhandledRejection', watch);
  try {
    const failing = {openExternal: async () => { throw new Error('Failed to open: The system cannot find the file specified. (0x2)'); }};
    assert.equal(await openOutside(failing, 'https://jobs.example.test/apply/42?email=someone@example.test', (...line) => logged.push(line)), false);
    assert.equal(await openOutside(windowsShell(opened), '', (...line) => logged.push(line)), false, 'an empty link opens nothing');
    assert.equal(await openOutside(windowsShell(opened), 'www.example.test/job', (...line) => logged.push(line)), true, 'a bare host opens with https://');
    await new Promise(setImmediate);
  } finally { process.off('unhandledRejection', watch); }
  assert.deepEqual(unhandled, []);
  assert.deepEqual(opened, ['https://www.example.test/job']);
  assert.deepEqual(logged.map(line => line[2].place), ['https://jobs.example.test', 'empty']);
  assert.ok(!JSON.stringify(logged).includes('someone@'), 'no path or query in the log');
});

test('a caller that says the failure itself gets a rejection with plain words', async () => {
  await assert.rejects(openOrThrow(windowsShell([]), 'about:blank'), /cannot be opened/);
  await assert.rejects(openOrThrow({openExternal: async () => { throw new Error('Failed to open (0x2)'); }}, 'https://x.example.test'), /0x2/);
});

// The class: every way out of the app goes through lib/open-outside.js, so no caller can fire shell.openExternal and drop its rejection again.
test('no main-process file calls shell.openExternal except lib/open-outside.js', () => {
  const files = [path.join(desktop, 'main.js'), ...fs.readdirSync(path.join(desktop, 'lib'), {recursive: true}).filter(file => file.endsWith('.js')).map(file => path.join(desktop, 'lib', file))];
  const found = files.filter(file => !file.endsWith(`${path.sep}open-outside.js`))
    .filter(file => fs.readFileSync(file, 'utf8').split('\n').some(line => /\bshell\)?\.openExternal\(/.test(line) && !/^\s*(\/\/|\*)/.test(line)))
    .map(file => path.relative(desktop, file).replaceAll('\\', '/'));
  assert.deepEqual(found, []);
});
