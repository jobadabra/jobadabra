// The Telegram sent log (lib/sent-log.js): every message the app puts in the person's chat is one line, ok or failed.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {setFile} from '../../../lib/sent-log.js';
import {api} from '../../../lib/telegram.js';
import {LOGS} from '../../../lib/log-view.js';

const fresh = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sentlog-')), 'telegram-sent.log');
const lines = file => fs.readFileSync(file, 'utf8').trim().split('\n').map(line => line.split('\t'));
const answering = (ok, description = '') => async () => ({status: ok ? 200 : 403, json: async () => (ok ? {ok, result: {}} : {ok, description})});

test('a sent message is one line: time, app, method, ok, its text on one line without HTML', async () => {
  const file = fresh();
  setFile(file);
  await api('t', 'sendMessage', {chat_id: 1, text: '<b>3 new matches</b>\nSenior SRE · 82'}, answering(true));
  const [[stamp, ...rest]] = lines(file);
  assert.match(stamp, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual(rest, ['app', 'sendMessage', 'ok', '3 new matches ⏎ Senior SRE · 82']);
  setFile(null);
});

test('a refused message is logged as failed, and the caller still gets the error', async () => {
  const file = fresh();
  setFile(file);
  await assert.rejects(api('t', 'sendMessage', {chat_id: 1, text: 'hi'}, answering(false, 'Forbidden: bot was blocked by the user')));
  assert.equal(lines(file)[0][3], 'failed: Forbidden: bot was blocked by the user');
  setFile(null);
});

test('only what lands in the chat is logged: no getUpdates, no tap answers', async () => {
  const file = fresh();
  setFile(file);
  await api('t', 'getUpdates', {}, answering(true));
  await api('t', 'answerCallbackQuery', {text: 'Saved'}, answering(true));
  assert.equal(fs.existsSync(file), false);
  setFile(null);
});

test('Settings → Logs lists the sent log', () => {
  assert.equal(LOGS.telegram.file, 'telegram-sent.log');
});

test('a message lost to the network is logged as failed, and the caller still gets the error', async () => {
  const file = fresh();
  setFile(file);
  await assert.rejects(api('t', 'sendMessage', {chat_id: 1, text: 'hi'}, async () => { throw new Error('getaddrinfo ENOTFOUND api.telegram.org'); }));
  assert.equal(lines(file)[0][3], 'failed: getaddrinfo ENOTFOUND api.telegram.org');
  setFile(null);
});
