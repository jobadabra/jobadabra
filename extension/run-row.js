// The row a tab's fill was logged under in the person's store, with the page it filled: a tab that went on to another form must not write into that job's row (A211, held-at-send.js).
import {pageKey} from './tab-pages.js';

const keyOf = tabId => `runid:${tabId}`;

/** Keeps the id of the row this tab's fill was logged under, for the Send that may follow. */
export const keepRun = (tab, id, job = '') => chrome.storage.session.set({[keyOf(tab.id)]: {id: String(id), page: pageKey(tab.url), job}});

/** The fill of the page `tab` ({id, url}) shows now: {id: its row, job: the job's address}, both '' when it was another page's or none was kept. */
export async function runOf(tab) {
  const kept = await chrome.storage.session.get(keyOf(tab.id)).catch(() => ({})), run = kept[keyOf(tab.id)];
  return run?.page === pageKey(tab.url) ? {id: run.id, job: run.job || ''} : {id: '', job: ''};
}
/** Its row id alone. */
export const runRowOf = async tab => (await runOf(tab)).id;

const privateOf = tabId => `privateFields:${tabId}`;
/** Keeps the labels of the fields the answer call named as ID, card or bank ones (app-core PRIVATE_RULE), for every run record of this tab's page. */
export async function keepPrivate(tab, ids, fields) {
  const labels = (fields || []).filter(field => (ids || []).includes(field.field)).map(field => String(field.label || '')).filter(Boolean);
  if (!labels.length) return;
  const all = [...new Set([...(await privateLabels(tab)), ...labels])];
  await chrome.storage.session.set({[privateOf(tab.id)]: {labels: all, page: pageKey(tab.url)}});
}
/** The labels keepPrivate kept for the page `tab` ({id, url}) shows now, from session storage; [] for another page or when none can be read. */
export async function privateLabels(tab) {
  const kept = (await chrome.storage.session.get(privateOf(tab.id)).catch(() => ({})))?.[privateOf(tab.id)];
  return kept?.page === pageKey(tab.url) ? kept.labels : [];
}
