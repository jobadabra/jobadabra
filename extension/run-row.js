// The row a tab's fill was logged under in the person's store, with the page it filled: a tab that went on to another form must not write into that job's row (A211, held-at-send.js).
import {pageKey} from './tab-pages.js';

const keyOf = tabId => `runid:${tabId}`;

/** Keeps the id of the row this tab's fill was logged under, for the Send that may follow. */
export const keepRun = (tab, id) => chrome.storage.session.set({[keyOf(tab.id)]: {id: String(id), page: pageKey(tab.url)}});

/** The row id of the fill of the page `tab` ({id, url}) shows now, or '' when it was another page's or none was kept. */
export async function runRowOf(tab) {
  const kept = await chrome.storage.session.get(keyOf(tab.id)).catch(() => ({})), run = kept[keyOf(tab.id)];
  return run?.page === pageKey(tab.url) ? run.id : '';
}
