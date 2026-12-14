// "New in this version" (renderer/whats-new-list.js) and the mini-tours (pages/mini-tours.js): every line and stop points at something that exists, in all seven languages.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {messages} from '../../../i18n/catalogs/pages/discovery-tours.js';
import {NEWS} from '../../../renderer/whats-new-list.js';
import {needsToast, updatedToast} from '../../../renderer/updated-toast.js';
import {MINI, stopsNow} from '../../../renderer/pages/mini-tours.js';

const html = fs.readFileSync(new URL('../../../renderer/index.html', import.meta.url), 'utf8');
const said = key => Object.entries(messages).filter(([, words]) => !words[key]).map(([locale]) => locale);

test('each new thing has its place on the page and its words', () => {
  assert.equal(new Set(NEWS.map(item => item.id)).size, NEWS.length, 'an id is used once');
  for (const {id, target, view, section} of NEWS) {
    assert.ok(html.includes(target.slice(1, -1)), `${id}: ${target}`);
    assert.ok(html.includes(`data-view="${view}"`) && (!section || html.includes(`data-settings-page="${section}"`)), id);
    for (const part of ['Title', 'Text']) assert.deepEqual(said(`news${id[0].toUpperCase()}${id.slice(1)}${part}`), [], id);
  }
});

test('each mini-tour has two or three stops, with words in every language', () => {
  for (const [place, stops] of Object.entries(MINI)) {
    assert.ok(stops.length >= 2 && stops.length <= 3, place);
    for (const stop of stops) for (const part of ['Title', 'Text']) assert.deepEqual(said(stop.id + part), [], stop.id);
  }
});

test('an empty page has nothing to walk through: fewer than two stops on screen is no tour', () => {
  assert.equal(stopsNow('interviews', () => true).length, 3);
  assert.equal(stopsNow('interviews', target => target !== '#iv-glance-prep').length, 2);
  assert.deepEqual(stopsNow('sessions', target => target === '#ss-decision'), []);
  assert.deepEqual(stopsNow('reports', () => true), []);
});

test('an update without a card: a toast with the version, its step opens that version\'s page', t => {
  const opened = [], url = 'https://www.jobadabra.top/changelog/0.9.56';
  globalThis.window = {pilot: {openExternal: address => opened.push(address)}};
  t.after(() => { delete globalThis.window; });
  const toast = updatedToast({version: '0.9.56', url});
  assert.deepEqual([toast.title, toast.action.label, opened.length], ['Updated to 0.9.56', 'See what’s new', 0]);
  toast.action.run();
  assert.deepEqual(opened, [url]);
  for (const key of ['updatedTo', 'seeNew', 'seeNewIn']) assert.deepEqual(said(key), [], key);
});

test('one link per update: the toast goes only when the card is due and has the link', () => {
  const build = {whatsNew: 'https://www.jobadabra.top/changelog/0.9.56'};
  assert.equal(needsToast({card: true}, build), false);
  assert.equal(needsToast({card: false}, build), true, 'a fixes-only update');
  assert.equal(needsToast({card: true}, {whatsNew: undefined}), true, 'a card without the link');
  assert.equal(needsToast({card: true}, null), true, 'the version could not be read');
  assert.equal(needsToast(null, build), false, 'no update');
});
