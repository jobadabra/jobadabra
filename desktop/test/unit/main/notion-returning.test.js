// A person who already has a Jobadabra workspace must give it back to the app: a Notion choice without it is refused once, before anything is built (owner, 29 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {refusal, rememberPage} from '../../../lib/notion-returning.js';

const PAGE = 'a'.repeat(32), ROOT = 'b'.repeat(32), still = async () => {};
const store = (settings = {}) => ({settings: () => settings, saveSettings: patch => Object.assign(settings, patch)});
const notion = routes => async url => {
  const path = new URL(url).pathname.replace('/v1/', '');
  const [status, body] = routes[path] || [404, {message: 'Could not find page.'}];
  return {ok: status === 200, status, headers: {get: () => null}, json: async () => body};
};

test('no workspace of their own yet: nothing is asked and nothing is refused', async () => {
  const fetcher = async () => { throw new Error('no call expected'); };
  assert.equal(await refusal({storage: store(), token: 't', fetcher, sleep: still}), '');
});

test('the choice holds their workspace: connect goes on', async () => {
  const fetcher = notion({[`pages/${PAGE}`]: [200, {id: PAGE}]});
  assert.equal(await refusal({storage: store({notionIds: {NOTION_PROFILE_PAGE_ID: PAGE}}), token: 't', fetcher, sleep: still}), '');
});

test('a template copy or a wrong page: refused, naming their page; the same choice again is their decision', async () => {
  const storage = store({notionIds: {NOTION_PROFILE_PAGE_ID: PAGE}, notionPageTitle: 'My search'});
  const said = await refusal({storage, token: 't', fetcher: notion({}), sleep: still});
  assert.match(said, /nothing was connected/);
  assert.match(said, /Select pages to share with Jobadabra/);
  assert.match(said, /My search/);
  assert.equal(await refusal({storage, token: 't', fetcher: notion({}), sleep: still}), '', 'pressed again: a new workspace is what they want');
});

test('Notion that cannot answer is no reason to refuse', async () => {
  const fetcher = notion({[`pages/${PAGE}`]: [401, {message: 'unauthorized'}]});
  assert.equal(await refusal({storage: store({notionIds: {NOTION_PROFILE_PAGE_ID: PAGE}}), token: 't', fetcher, sleep: still}), '');
});

test('after a connect the page holding the workspace is kept by name, for the next time', async () => {
  const storage = store();
  const fetcher = notion({[`pages/${PAGE}`]: [200, {id: PAGE, parent: {page_id: ROOT}}],
    [`pages/${ROOT}`]: [200, {id: ROOT, properties: {title: {type: 'title', title: [{plain_text: 'Jobadabra · Mac'}]}}}]});
  await rememberPage({storage, token: 't', ids: {NOTION_PROFILE_PAGE_ID: PAGE}, fetcher});
  assert.equal(storage.settings().notionPageTitle, 'Jobadabra · Mac');
  await rememberPage({storage, token: 't', ids: undefined, fetcher});
  assert.equal(storage.settings().notionPageTitle, 'Jobadabra · Mac', 'nothing found: the old name stays');
});
