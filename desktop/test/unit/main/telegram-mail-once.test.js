// One Gmail check, one "Checking Gmail and Calendar" notice: a press while a check runs joins it and Telegram is not told again.
// Why (owner's Telegram, 18 Nov 2026): two presses 34 s apart sent the notice twice for one check.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as pipeline from '../../../lib/pipeline.js';
import {tracked} from '../../../lib/pipeline-queue.js';
import {createStorage} from '../../../lib/storage.js';
import * as telegram from '../../../lib/telegram.js';

const fakeCrypto = {encrypt: v => Buffer.from(v).toString('base64'), decrypt: s => Buffer.from(s, 'base64').toString()};

test('a second Check Gmail press while a check runs sends no second notice, and starts no second check', async () => {
  const storage = createStorage(fs.mkdtempSync(path.join(os.tmpdir(), 'mail-once-')), fakeCrypto);
  storage.setSecret('TELEGRAM_BOT_TOKEN', '1:fake');
  storage.saveSettings({telegramChatId: '42'});
  const sent = [];
  const fetcher = async (url, init) => { sent.push(JSON.parse(init.body).text); return new Response(JSON.stringify({ok: true, result: {}})); };
  let finish;
  const going = new Promise(resolve => { finish = resolve; });
  // The check already running (as the first press starts it), held open until the test ends it.
  const first = tracked(storage, 'mail', 'you', () => {}, async () => { await going; return {ok: true, result: null}; }, {}, () => ({}));
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(pipeline.running()?.kind, 'mail');
    const second = await telegram.runCommand(storage, 'mail', '', () => {}, fetcher);
    assert.match(second.text, /Checking Gmail and Calendar/);   // the window still says what is happening
    assert.deepEqual(sent, []);                                  // Telegram is not told again
    assert.equal(pipeline.queued().filter(ticket => ticket.kind === 'mail').length, 0);   // joined, not queued
  } finally {
    finish();   // a failed assertion still ends the held check, so the run exits
    await first;
  }
});
