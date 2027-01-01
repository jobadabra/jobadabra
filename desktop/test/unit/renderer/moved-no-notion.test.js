// A moved account (settings.store 'server'): no screen of Settings asks for Notion again. Why (1 Jan 2027): the person takes Jobadabra's access to Notion away after the move so that an older computer
// stops writing there; connecting again could give that one its access back.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {document, window} = globalThis;
const say = {label: 'Jobadabra', caps: [], trying: false, tracking: true};
window.pilot = new Proxy({storeState: async () => say}, {get: (known, name) => known[name] || (async () => ({}))});
const add = (id, under = document.body) => { const node = document.createElement('div'); node.id = id; under.append(node); return node; };
add('job-drawer-backdrop');
const interval = globalThis.setInterval;
globalThis.setInterval = (...args) => interval(...args).unref();   // the pages' own clocks must not keep the test alive
const {shared} = await import('../../../renderer/pages/shared.js');
const {showNotionPanel} = await import('../../../renderer/pages/notion-connect.js');
const {showStore} = await import('../../../renderer/pages/data.js');
globalThis.setInterval = interval;
const $ = id => document.getElementById(id);

test('Settings: the data card says our servers, and neither it nor the Notion row offers Notion', async () => {
  for (const id of ['store-pill', 'store-lead', 'store-where', 'store-keep', 'store-connect', 'store-move', 'backup-notion-line', 'data-notion-line', 'set-notion-benefits', 'set-notion-choose', 'set-notion-oauth']) add(id);
  add('store-cloud', add('github', add('facts')));
  add('benefit', $('set-notion-benefits'));   // already drawn
  const offers = async (store, notion) => {
    shared.state = {settings: {store}, notion, store: say};
    await showStore(); showNotionPanel();
    return ['store-move', 'store-connect', 'store-lead', 'facts', 'set-notion-oauth', 'set-notion-benefits', 'set-notion-choose'].filter(id => !$(id).hidden);
  };
  const connected = {NOTION_PROFILE_PAGE_ID: 'made-up'};
  assert.deepEqual([await offers('server', connected), await offers('server', {})], [[], []], 'with the old connection still kept, and without one');
  assert.equal($('store-pill').textContent, 'On our servers');
  assert.deepEqual(await offers('sqlite', connected), ['store-move', 'store-lead', 'facts', 'set-notion-oauth', 'set-notion-choose'], 'on this computer: as before');
});
