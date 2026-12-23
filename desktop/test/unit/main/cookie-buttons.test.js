// What each button of a cookie banner does (lib/popup-pick.js): one fixed effect per button, kept per banner, and "not answered" whenever a button was not judged, so nothing is accepted on a guess (A253).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cookieButtonsAnswer, readCookieButtons} from '../../../lib/popup-pick.js';

const memory = () => { const files = {}; return {readText: name => files[name] ?? null, writeText: (name, text) => { files[name] = text; }}; };
const claude = (does, sent = []) => ({messages: {create: async request => { sent.push(request); return {stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({buttons: Object.entries(does).map(([label, effect]) => ({label, does: effect}))})}]}; }}});
const BANNER = {'Manage preferences': 'settings', 'Allow all': 'accept'}, buttons = Object.keys(BANNER);

test('each button gets one fixed effect, asked once and kept; only the labels are sent', async () => {
  const storage = memory(), sent = [];
  assert.deepEqual(await readCookieButtons(storage, {buttons}, {client: claude(BANNER, sent)}), {does: BANNER, how: 'ai'});
  assert.deepEqual(await readCookieButtons(storage, {buttons: [...buttons].reverse()}, {client: null}), {does: BANNER, how: 'kept'});
  assert.deepEqual([sent.length, JSON.parse(sent[0].messages[0].content)], [1, {buttons}]);
});

test('not answered: no AI, a failed call, a button left out, an unknown effect', async () => {
  const failing = {messages: {create: async () => { throw new Error('busy'); }}};
  for (const client of [null, failing, claude({'Allow all': 'accept'}), claude({...BANNER, 'Allow all': 'maybe'})]) {
    const storage = memory();
    assert.deepEqual(await cookieButtonsAnswer(storage, {buttons}, {client}), {ok: true, does: {}, unanswered: true});
    assert.equal(storage.readText('cookie-buttons.json'), null, 'nothing is kept');
  }
});

test('a banner still there after its button: the kept answer is dropped and asked again', async () => {
  const storage = memory(), sent = [];
  await readCookieButtons(storage, {buttons}, {client: claude(BANNER, sent)});
  assert.deepEqual(await cookieButtonsAnswer(storage, {buttons, forget: true}), {ok: true, forgotten: true});
  await readCookieButtons(storage, {buttons}, {client: claude(BANNER, sent)});
  assert.equal(sent.length, 2);
});
