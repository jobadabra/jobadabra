// "New in this version" (renderer/whats-new-list.js) and the mini-tours (pages/mini-tours.js): every line and stop points at something that exists, in all seven languages.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {messages} from '../../../i18n/catalogs/pages/discovery-tours.js';
import {NEWS} from '../../../renderer/whats-new-list.js';
import {createUpdateNotice, updatedToast} from '../../../renderer/updated-toast.js';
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
  const rows = MINI.sessions[0].target;   // the first row of the stage shown (the pipeline, 17 Dec 2026)
  assert.deepEqual(stopsNow('sessions', target => target === rows), []);
  assert.deepEqual(stopsNow('reports', () => true), []);
  assert.equal(stopsNow('sessions', () => true).length, 3);
  assert.deepEqual(stopsNow('sessions', target => target !== rows), [], 'no application yet: no Applying tour, even with its other stops drawn');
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

test('one link per update, and never none: the card when it is due, else the toast, once the person can see it', async () => {
  const told = [], now = {quiet: false, page: true};
  const start = card => { const notice = createUpdateNotice({quiet: () => now.quiet, hasPage: async () => now.page, toast: update => told.push(update.version)}); notice.hold({version: '0.9.56', card}); return notice; };
  const toasts = async (notice, tries = 1) => { told.length = 0; for (let i = 0; i < tries; i++) await notice.tell(); return told.length; };
  assert.equal(await toasts(start(false), 3), 1, 'a fixes-only update: one toast, not one per page');
  const due = start(true);
  assert.equal(await toasts(due, 2), 0, 'started on another page: the card comes on Focus');
  assert.equal(due.waits(), true, 'and the link is still owed');
  due.cardDrawn(true);
  assert.deepEqual([due.waits(), await toasts(due)], [false, 0], 'the card gave it');
  now.quiet = true;
  const hidden = start(false);
  assert.equal(await toasts(hidden), 0, 'the window is hidden: a toast would go unseen');
  now.quiet = false;
  assert.equal(await toasts(hidden), 1, 'the person is back');
  now.page = false;
  const unlinked = start(true);
  unlinked.cardDrawn(false);
  assert.equal(await toasts(unlinked), 1, 'a card without the link does not count');
});
