// Guard: privacy and data loss. Every file and every setting the app or the engine keeps is sorted (lib/data-sorted.js): goes to the person's account, secret, stays, or of this computer only. Without it a new
// private file could leave with a move, or a new Mac would silently miss something of the person's.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {COMPUTER, FILES, filesThatGo, FOR_GOOD, forGood, GOES, SET_ASIDE, SECRET, SETTINGS, settingsThatGo, sortOf} from '../../../lib/data-sorted.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
function sources(dir, ending, skip = ['node_modules', 'vendor', '__pycache__']) {
  return fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return skip.includes(entry.name) ? [] : sources(full, ending);
    return ending.test(entry.name) && entry.name !== 'data-sorted.js' ? [fs.readFileSync(full, 'utf8')] : [];
  });
}
const js = [fs.readFileSync(path.join(ROOT, 'desktop/main.js'), 'utf8'), ...sources(path.join(ROOT, 'desktop/lib'), /\.m?js$/)], py = sources(path.join(ROOT, 'src'), /\.py$/);
const found = (texts, rule, name = match => match[1]) => texts.flatMap(text => [...text.matchAll(rule)].map(name));

/** The names the code gives to what it keeps in the data folder. A name built at run time is cut at its first variable. */
function kept() {
  const names = [
    ...found(js, /(?:storage|store|s)\.path\(['`]([^'`]+)['`]/g), ...found(js, /\b(?:read|write)Text\(['`]([^'`]+)['`]/g),
    ...found(js, /path\.join\((?:storage\.)?dir, '([^']+)'/g), ...found(js, /['`](data\/[\w./-]+)['`]/g),
    ...found(js, /\b[A-Z_]*(?:FILE|FOLDER|DRAFTS|MARK|PREVIOUS|FORMS|CACHE|STATE|QUEUE|JUDGED) = '([\w./-]+\.(?:json|txt|md|pdf|sealed|mark)|(?:board-read|linkedin-[a-z-]+|background-browser|interviews|tester-findings|test-backups|kept-forms))'/g),
    ...found(py, /\bDATA ?\/ ?'([^']+)'/g, match => `data/${match[1]}`), ...found(py, /\bCONFIG ?\/ ?'([^']+)'/g, match => `config/${match[1]}`),
  ];
  // `path.join(dir(storage), 'x')`: in the letter's folder where the file itself says so, else in the CV's.
  for (const text of js) for (const [, name] of text.matchAll(/\bdir\(storage\), '([^']+)'/g)) names.push((/\bdir = storage => [^\n]*'cover-letter/.test(text) ? 'cover-letter/' : 'cv/') + name);
  return [...new Set(names.map(name => name.split('${')[0].replace(/[/-]$/, '')).filter(Boolean))];
}
// Names the scan meets that are folders holding sorted things, or are in no person's data folder.
const NOT_KEPT = {
  parents: ['data', 'config', 'cv', 'data/'],
  otherFolders: ['assets', 'jobadabra.mcpb', 'LibreOffice.app', 'LibreOffice', 'program', 'python3', 'Chromium Embedded Framework'],
};

test('every kind of file that goes says what a deletion does with its copies elsewhere', () => {
  for (const [rule, sort, why, group] of FILES) if (sort === GOES) assert.ok([FOR_GOOD, SET_ASIDE].includes(group), `${why} (${rule}) names no group`);
  assert.deepEqual(['recordings/a.webm', 'interviews/x/transcript.txt', 'interviews/x/meta.json'].map(forGood), [true, true, true]);
  assert.deepEqual(['portrait.md', 'sessions.json', 'review-states.json', 'apply-runs/a.json', 'data/linkedin-messages.json', 'person-changes.json', 'cv.pdf', 'cv/cv.json', 'cover-letter/a.pdf', 'config/search.json', 'nobody-sorted-this'].filter(forGood), []);
});

test('every file the app or the engine keeps is sorted', () => {
  const names = kept();
  assert.ok(names.length > 90 && ['data/mail-state.json', 'cv.pdf', 'waiting-answers.json'].every(name => names.includes(name)), `the scan finds the code's names (${names.length})`);
  const new_ = names.filter(name => !sortOf(name) && !Object.values(NOT_KEPT).flat().includes(name));
  assert.deepEqual(new_, [], `new files: sort each in lib/data-sorted.js FILES (goes to the account, secret, stays, this computer only): ${new_.join(', ')}`);
});

test('every setting is sorted once', () => {
  const sorted = Object.values(SETTINGS).flat();
  const names = new Set([...found([...js, ...sources(path.join(ROOT, 'desktop/renderer'), /\.js$/)], /\bsettings(?:\(\))?\??\.([a-zA-Z_]\w*)\b(?!\s*\()/g), ...found(js, /saveSettings\(\{([a-zA-Z_]\w*)[:,}]/g)]);
  const ignored = name => /^(demo|test)[A-Z]|^(js|json|mjs|test|claudeReadyTest|anthropicKeyTest)$/.test(name);
  const new_ = [...names].filter(name => !sorted.includes(name) && !ignored(name));
  assert.deepEqual(new_, [], `new settings: sort each in lib/data-sorted.js SETTINGS: ${new_.join(', ')}`);
  assert.deepEqual(sorted.filter((name, at) => sorted.indexOf(name) !== at), [], 'sorted twice');
});

test('no secret goes, and everything of the person does, private answers and recorded calls too', () => {
  for (const name of ['secrets.json', 'kept-forms/a.json', 'background-browser/Default/Cookies', 'own-install.json', 'data/site_tokens.json', 'phone-link.sealed']) assert.equal(sortOf(name), SECRET, name);
  for (const name of ['interviews/1/meta.json', 'recordings/call.m4a', 'answer-chains/a.json', 'waiting-answers.json', 'learned-words.json']) assert.equal(sortOf(name), GOES, name);
  assert.equal(sortOf('data/account/x/tracker.sqlite'), COMPUTER);
  const went = settingsThatGo({questionVerdicts: {disability: {}}, license: {key: 'k'}, cloudConsent: {at: 'x'}, minFit: 70, apply: {mode: 'check'}});
  assert.deepEqual(went, {questionVerdicts: {disability: {}}, minFit: 70, apply: {mode: 'check'}});
});

test('the files that go are listed with their sizes, and one nobody sorted is told and left', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-sorted-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  for (const name of ['cv.pdf', 'cv/cv.json', 'cv/tailored/a.json', 'cv/tailored/a.png', 'cv/new-thing.json', 'config/search.json', 'config/work-rights.json', 'cover-letter/letter.json', 'secrets.json', 'settings.json', 'brand-new.json', 'interviews/1/meta.json']) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), {recursive: true});
    fs.writeFileSync(path.join(dir, name), 'four');
  }
  fs.symlinkSync('/etc', path.join(dir, 'cv/assets'));
  const {files, unsorted} = filesThatGo(dir);
  assert.deepEqual(files.map(file => file.name).sort(), ['config/search.json', 'cover-letter/letter.json', 'cv.pdf', 'cv/cv.json', 'cv/tailored/a.json', 'interviews/1/meta.json']);
  assert.ok(files.every(file => file.size === 4));
  assert.deepEqual(unsorted.sort(), ['brand-new.json', 'cv/new-thing.json']);
  assert.ok([GOES, COMPUTER].every(sort => FILES.some(([, each]) => each === sort)));
});
