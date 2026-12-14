// Apply with no browser installed (#520), registered by journeys.test.js so the shared scenario file stays within its size limit: no form session is left behind.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as terminals from '../lib/terminals.js';
import * as apply from '../lib/apply.js';
import {createStorage} from '../lib/storage.js';

const storageOf = () => createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-')), {encrypt: v => Buffer.from(v).reverse().toString('base64'), decrypt: s => Buffer.from(s, 'base64').reverse().toString()});

// #520: start() made a form session per job and then found no browser: the sessions stayed in the Applying page with no tab (applyOne already removes its own).
test('scenario: Apply to N jobs with no browser installed leaves no form session behind in Applying (#520)', async () => {
  const real = process.platform, home = {HOME: process.env.HOME, LOCALAPPDATA: process.env.LOCALAPPDATA, ProgramFiles: process.env.ProgramFiles, 'ProgramFiles(x86)': process.env['ProgramFiles(x86)']};
  process.env.HOME = process.env.LOCALAPPDATA = process.env.ProgramFiles = process.env['ProgramFiles(x86)'] = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-home-'));   // a Windows runner has Chrome under Program Files   // the launcher reads a browser's profile folder: never the owner's
  Object.defineProperty(process, 'platform', {value: 'win32'});   // the only launcher that returns null when no browser is installed
  const before = terminals.list().map(s => s.id);
  try {
    const result = await apply.start(storageOf(), {n: 1, mode: 'chrome'}, () => ({unref() {}}),
      async () => ({jobs: [{url: 'https://jobs.example.test/nochrome-520', status: 'saved', fit: 60, title: 'SRE', company: 'A', kit: true}]}));
    assert.equal(result.ok, false);
    assert.match(result.error, /No supported browser/, 'the test must reach the no-browser branch');
    const left = terminals.list().filter(s => !before.includes(s.id));
    left.forEach(s => terminals.remove(s.id));
    assert.deepEqual(left.map(s => s.url), []);
  } finally { Object.defineProperty(process, 'platform', {value: real}); for (const [name, value] of Object.entries(home)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } }
});

// Why (14 Dec 2026, owner: "I quit the app during download … Now, when reopening the app, the download did not finish"): Apply's hidden browser was then missing for good, with nothing said.
test('scenario: the person quits while the browser downloads: the quit names it, the next start downloads it again, and an Apply pressed meanwhile waits for that one download', async () => {
  const {backgroundBrowserAddon, browserAddonOf} = await import('../lib/background-browser-download.js');
  const critical = await import('../lib/critical.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-journey-browser-'));
  const start = () => {   // one run of the app on the same data folder
    const storage = {path: name => path.join(root, name)}, run = {storage, there: false, calls: 0};
    run.addon = backgroundBrowserAddon(storage, {find: () => (run.there ? '/browser' : null), install: () => { run.calls++; return new Promise((resolve, reject) => { run.end = () => { run.there = true; resolve('/browser'); }; run.die = () => reject(new Error('the app quit')); }); }});
    return run;
  };
  try {
    const first = start(), cut = first.addon.start();
    assert.deepEqual(critical.labels(), ["Downloading Jobadabra's browser"], 'the quit question has something to ask about');
    const second = start();
    second.addon.resume();
    const apply = browserAddonOf(second.storage).start();   // what an Apply in a hidden-browser mode waits for (lib/job-actions-handlers.js needBrowser)
    assert.equal(second.calls, 1, 'one download, not two');
    second.end();
    assert.equal(await apply, '/browser');
    first.die(); await cut;
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});
