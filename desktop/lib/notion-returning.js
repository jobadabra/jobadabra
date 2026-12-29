// Someone coming back to their own Jobadabra workspace: the page it sits in is remembered by name, and a Notion choice that leaves the workspace out is refused.
import '../i18n/notion-choice.js';
import {t} from '../i18n/index.js';
import * as notion from './notion.js';

let refused = '';   // the workspace and the choice refused last: only that same choice again goes on

// The page to tick, as the person knows it: its name when kept for this very workspace, else how to recognise it.
const pageWords = settings => {
  const {page, name} = settings.notionPage || {};
  return name && page === settings.notionIds?.NOTION_PROFILE_PAGE_ID ? t('notionChoice.named', {name}) : t('notionChoice.unnamed');
};

/**
 * Why this sign-in must not connect, or '' to go on. Refused only when Notion says the person's own Profile page is not in what they gave.
 * Why (owner, 29 Dec 2026: "we should instruct the user what to select"): the template copy or a wrong page starts an empty Profile; the same choice pressed again is theirs.
 */
export async function refusal({storage, token, choice = '', fetcher, sleep = ms => new Promise(done => setTimeout(done, ms)), tries = 3}) {
  const page = storage.settings().notionIds?.NOTION_PROFILE_PAGE_ID;
  if (!page) return '';
  const asked = `${page}:${choice}`;
  if (refused === asked) { refused = ''; return ''; }
  for (let attempt = 0; attempt < tries; attempt++) {
    try { await notion.call(token, 'GET', `pages/${page}`, null, fetcher); refused = ''; return ''; }
    catch (error) {
      if (error.status !== 404) return '';
      if (attempt < tries - 1) await sleep(3000);   // Notion can take a few seconds to share a page with a new connection
    }
  }
  refused = asked;
  return t('notionChoice.notYours', {page: pageWords(storage.settings())});
}

/** After a connect: keep the name of the page the workspace sits in. A name is a help, never a reason to fail the connect. */
export async function rememberPage({storage, token, ids, fetcher}) {
  if (!ids?.NOTION_PROFILE_PAGE_ID) return;
  try {
    const root = await notion.workspaceRoot(token, ids, fetcher);
    const title = notion.titleOf(await notion.call(token, 'GET', `pages/${root}`, null, fetcher)).trim();
    if (title) storage.saveSettings({notionPage: {page: ids.NOTION_PROFILE_PAGE_ID, name: title}});
  } catch { /* no page above it, or Notion busy: the prompt says how to recognise it instead */ }
}
