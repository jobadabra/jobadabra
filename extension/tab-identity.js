// A tab's identity: which application it is (spec: docs/superpowers/specs/2026-10-10-application-journey.md, step 2). Every report to the app carries it,
// the app resolves the session one way (desktop/lib/journey-identity.js) and answers the id it used, which bindSession keeps on the tab.
// The keys `session:<tab>` (the application), `job:<tab>` / `from:<tab>` (the posting the tab was opened for) are named only here (KEY); every other file
// uses KEY or the helpers below. Guard: desktop/test/unit/extension/extension-tab-identity.test.js (it fails when another file builds one of these names).
// Invariant: the job of a tab is its posting, never the page it is on now (a sign-in page carries the posting that led to it).
import {isRead} from './background-session.mjs';
import {sessionGet} from './tab-memory.js';
import {pageKey, parseMark} from './tab-pages.js';

export const KEY = {session: tabId => `session:${tabId}`, job: tabId => `job:${tabId}`, from: tabId => `from:${tabId}`};
export const IDENTITY_KEYS = tabId => [KEY.from(tabId), KEY.job(tabId), KEY.session(tabId)];

export async function jobOf(tab) {
  const stored = await sessionGet([KEY.from(tab.id), KEY.job(tab.id)]);
  return stored[KEY.job(tab.id)] || stored[KEY.from(tab.id)] || pageKey(tab.url);
}
export const sessionOf = async tabId => (tabId == null ? '' : (await sessionGet(KEY.session(tabId)))[KEY.session(tabId)] || '');
export const fromOf = async tabId => (await sessionGet(KEY.from(tabId)))[KEY.from(tabId)];
// A page the app opened starts its own job: the session and job a tab that happened to open it handed over are dropped (background.js).
export async function startJob(tabId, posting) {
  await chrome.storage.session.remove([KEY.job(tabId), KEY.session(tabId), `submit:${tabId}`, `judged:${tabId}`]);   // a new job: the last one's Submit no longer holds its pages back (after-submit.js afterOwnSubmit)
  await chrome.storage.session.set({[KEY.from(tabId)]: posting});
}
// What a tab opened by an application's tab inherits from it (tabs.js followOpener): its entries to set on the new tab, from the opener's stored values.
export function inheritedEntries(stored, opener, tabId) {
  const next = {};
  for (const name of ['session', 'from', 'job']) if (stored[KEY[name](opener)]) next[KEY[name](tabId)] = stored[KEY[name](opener)];
  return next;
}

let browserKept = null;
/**
 * This browser (one Chrome profile), the same across its restarts, unlike `boot`: the app keeps each browser's tabs and its Stop apart, so a second profile or a test Chrome with this
 * extension never makes this one's forms look closed (8 Oct 2026). -> a random id made once and kept in storage, nothing about you; '' when storage cannot be read.
 */
export const browserId = () => (browserKept ||= chrome.storage.local.get('browserId').then(async ({browserId: kept}) => {
  if (kept) return String(kept);
  const made = crypto.randomUUID();
  await chrome.storage.local.set({browserId: made});
  return made;
}).catch(() => ''));

// The browser run this extension is in (tab-memory.js): the app refuses a job match across runs (#43, #2753), so every report that names a tab sends it.
export const runId = async () => String((await sessionGet('boot')).boot || '');

// -> {session, job, url, boot}: what the app needs to know which application a report is about, and which browser it comes from.
export async function identityOf(tab) {
  const session = (await sessionOf(tab.id)) || parseMark(tab.url);   // the id in the address: owned at first sight, and again after Chrome restores the tab
  return {session, job: String(await jobOf(tab)).split('#')[0], url: String(tab.url || '').split('#')[0], boot: await runId()};
}

/**
 * The query of an ask about a tab's job (/extension/me, /extension/kit): its address, and the tab's session when it has one.
 * Why (20 Dec 2026, Codex on #4979): a job named only after "#" was asked for by the bare page, so it got the general CV; the app answers by the session (desktop/lib/session-job.js).
 */
export async function jobQuery(tab, url) {
  const session = await sessionOf(tab.id) || parseMark(tab.url);
  return `url=${encodeURIComponent(url)}${session ? `&session=${encodeURIComponent(session)}` : ''}`;
}

// The app answered which session it resolved: kept on the tab, so the next report carries it.
// Why (13 Dec 2026, the practice app): the app answered a check's tab with the application that job already had; the tab became that application's and the form was filled, although a check fills nothing. A read keeps its own id.
export async function bindSession(tabId, answered, carried = '') {
  if (!answered || answered === carried || await isRead(carried || await sessionOf(tabId))) return false;
  await chrome.storage.session.set({[KEY.session(tabId)]: answered}).catch(() => {});
  return true;
}

// The session named in the tab's own address (#jobpilotto-fill=<id>) is kept on the tab at once; and the mark a carried page gets names it again.
export async function bindMark(tabId, url) {
  const named = parseMark(url);
  if (named) await chrome.storage.session.set({[KEY.session(tabId)]: named}).catch(() => {});
}
export async function markFor(tabId) {
  const owner = await sessionOf(tabId);
  return owner ? `jobpilotto-fill=${owner}` : 'jobpilotto-fill';
}
