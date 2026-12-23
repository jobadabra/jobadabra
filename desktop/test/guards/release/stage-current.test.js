// Guard: release — without it the app, restarted from source after an update, answers Telegram with the old bot code while Python already sends the new buttons.
// Why (owner, 13 Dec 2026: "Dismiss · …" answered "Unknown button"): the app's own restart does not run npm start, so shared/ stayed at the morning's copy.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {COPIES, copiesCurrent, isCurrent} from '../../../scripts/stage-current.mjs';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('a copy is current only while every source file is in it, unchanged', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-current-'));
  try {
    const repo = path.join(root, 'repo'), shared = path.join(root, 'shared');
    for (const [from, to] of COPIES) {
      const isFolder = !path.extname(from), source = path.join(repo, from), copy = path.join(shared, to);
      for (const base of [source, copy]) {
        fs.mkdirSync(isFolder ? path.join(base, 'bot-copy') : path.dirname(base), {recursive: true});
        fs.writeFileSync(isFolder ? path.join(base, 'bot-copy', 'en.js') : base, 'same');
      }
    }
    const bundle = path.join(shared, 'bot-worker.js'), at = seconds => new Date(Date.UTC(2026, 11, 13, 9, 0, seconds));
    assert.equal(isCurrent(repo, shared), false, 'no bot bundle: the Worker of "always on" is uploaded from it');
    fs.writeFileSync(bundle, 'bundle');
    fs.utimesSync(path.join(shared, 'app-core', 'bot-copy', 'en.js'), at(0), at(0));
    fs.utimesSync(bundle, at(1), at(1));
    assert.equal(isCurrent(repo, shared), true);
    fs.utimesSync(bundle, at(-1), at(-1));
    assert.equal(isCurrent(repo, shared), false, 'the copies are newer than the bundle: a files-only staging (tools/auto-pull.sh) ran last');
    assert.equal(copiesCurrent(repo, shared), true, 'auto-pull must not copy again every 2 minutes for a bundle it never renews');
    fs.utimesSync(bundle, at(1), at(1));
    const deep = path.join(repo, 'app-core', 'src', 'bot-copy', 'en.js');
    fs.writeFileSync(deep, 'new!');   // the same length: the words are compared, not the size
    assert.equal(isCurrent(repo, shared), false, 'a changed file, in a folder too');
    fs.writeFileSync(deep, 'same');
    fs.writeFileSync(path.join(repo, 'app-core', 'src', 'added.js'), 'x');
    assert.equal(isCurrent(repo, shared), false, 'a new file');
    assert.equal(isCurrent(repo, path.join(root, 'none')), false, 'no copy at all');
    fs.rmSync(path.join(repo, 'extension', 'recipe-schema.js'));
    assert.equal(isCurrent(repo, shared), false, 'a source that is gone is not current, and never throws: the app must start');
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test('every start from source looks, before main.js reads shared/, and an error in the look never stops the start', () => {
  const start = fs.readFileSync(path.join(desktop, 'start.js'), 'utf8');
  assert.match(start, /\n\s*try \{[^}]*await outdated\(\)[\s\S]*\} catch \(error\) \{ console\.error\(`Building shared[\s\S]*import\('\.\/main\.js'\)/);
});

// Why (13 Dec 2026, "the app starts" red on #4670): the module read process.argv[1] as a path; Electron puts a flag there, so the import threw and no window opened.
test('the check loads whatever the app was started with', () => {
  const script = `process.argv[1] = '--remote-debugging-port=0'; await import(${JSON.stringify(new URL('../../../scripts/stage-current.mjs', import.meta.url).href)});`;
  execFileSync(process.execPath, ['--input-type=module', '-e', script], {stdio: 'pipe'});
});
