// A person coming back to their Notion after importing a profile: template copy, then another workspace, then their own page (owner, 29 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {refusal, rememberPage} from '../lib/notion-returning.js';

const PAGE = 'f'.repeat(32), ROOT = '1'.repeat(32);
const answer = body => ({ok: !!body, status: body ? 200 : 404, headers: {get: () => null}, json: async () => body || {message: 'Could not find page.'}});
const notion = shared => async url => answer(shared[new URL(url).pathname.replace('/v1/', '')]);

test('scenario: an imported profile connects Notion: a template copy and a wrong workspace connect nothing, their own page does, and its name is told next time', async () => {
  const settings = {notionIds: {NOTION_PROFILE_PAGE_ID: PAGE}};
  const storage = {settings: () => settings, saveSettings: patch => Object.assign(settings, patch)};
  const ask = (choice, shared = {}) => refusal({storage, token: 't', choice, fetcher: notion(shared), sleep: async () => {}});
  assert.match(await ask('mine:template'), /nothing was connected[^]*starts with/);
  assert.match(await ask('other:pages'), /nothing was connected/);
  const own = {[`pages/${PAGE}`]: {id: PAGE, parent: {page_id: ROOT}}, [`pages/${ROOT}`]: {id: ROOT, properties: {title: {type: 'title', title: [{plain_text: 'My job search'}]}}}};
  assert.equal(await ask('mine:pages', own), '');
  await rememberPage({storage, token: 't', ids: settings.notionIds, fetcher: notion(own)});
  assert.match(await ask('mine:template'), /My job search/);
});
