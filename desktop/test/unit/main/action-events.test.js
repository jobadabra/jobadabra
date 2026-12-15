// The main actions counted at the one IPC wrapper (lib/action-events.js): only a fixed name and ok leave, the handler answers as before, and every listed name is a real handler.
// Guard: privacy — without it an argument or an answer (a job, an address, a CV) could ride on the `action` event, or a renamed channel could stop being counted unseen.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {ACTIONS, countActions} from '../../../lib/action-events.js';
import {EVENTS, cleanProps} from '../../../lib/analytics.js';

const DESKTOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function handlerNames() {
  const names = new Set(), files = [path.join(DESKTOP, 'main.js')];
  const walk = dir => { for (const entry of fs.readdirSync(dir, {withFileTypes: true})) { const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else if (entry.name.endsWith('.js')) files.push(full); } };
  walk(path.join(DESKTOP, 'lib'));
  for (const file of files) for (const match of fs.readFileSync(file, 'utf8').matchAll(/ipcMain\.handle\('([\w:.-]+)'/g)) names.add(match[1]);
  return names;
}

test('every listed action is a handler the app registers, with a fixed lower-case name used once', () => {
  const handlers = handlerNames();
  assert.deepEqual(Object.keys(ACTIONS).filter(name => !handlers.has(name)), [], 'listed channels no handler registers: rename or remove them');
  const names = Object.values(ACTIONS);
  for (const name of names) assert.match(name, /^[a-z][a-z0-9_]{0,29}$/);
  assert.equal(new Set(names).size, names.length);
  assert.ok(EVENTS.includes('action'));
});

test('a listed press answers as before and sends only its name and ok; a refusal and a throw count as not ok; an unlisted one is not wrapped', async () => {
  const registered = {}, sent = [];
  const handle = countActions((name, fn) => { registered[name] = fn; }, (event, props) => sent.push({event, props}));
  const own = () => 'same';
  handle('exportJobs', (_event, secret) => ({ok: true, file: `/Users/anna/${secret}.csv`}));
  handle('boardAdd', () => ({ok: false, error: 'https://jobs.example refused'}));
  handle('setTheme', () => { throw new Error('Anna Müller'); });
  handle('state', own);
  assert.deepEqual(await registered.exportJobs({}, 'anna'), {ok: true, file: '/Users/anna/anna.csv'});
  assert.deepEqual(await registered.boardAdd({}), {ok: false, error: 'https://jobs.example refused'});
  await assert.rejects(registered.setTheme({}), /Anna Müller/);
  assert.equal(registered.state, own);
  assert.deepEqual(sent, [{event: 'action', props: {action: 'jobs_exported', ok: true}}, {event: 'action', props: {action: 'board_added', ok: false}}, {event: 'action', props: {action: 'theme_set', ok: false}}]);
  for (const {props} of sent) assert.deepEqual(cleanProps(props), props);
});

test('a count that throws never breaks the press', async () => {
  const registered = {};
  countActions((name, fn) => { registered[name] = fn; }, () => { throw new Error('no network'); })('backupNow', () => 'done');
  assert.equal(await registered.backupNow({}), 'done');
});
