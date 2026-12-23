// Telling the app which tabs are open (moved out of background.js, 8 Oct 2026): the report of open job and form tabs (the app's "Opened in Chrome" and "form closed"), every 30 s
// and when a tab changes, the badge that says whether the app is reachable, and looking at an armed page that finished loading before anything looked at it. A FLOW FILE
// (docs/flows/applying.md). Guards: the tab-pages, forms-open and tab-memory tests in desktop/test and the matrix (npm run flows).
import {displayText} from './display-cache.js';
import {IDENTITY_KEYS, browserId} from './tab-identity.js';
import {JOB_SITES} from './flow.js';
import {api} from './flow.js';
import {autoRead} from './visit.js';
import {consider, tabReloaded} from './fill-flow.js';
import {decide} from './log.js';
import {ensureAlarm} from './report-alarm.js';
import {createReportRetry} from './report-retry.js';
import {fillKey} from './fill-flow.js';
import {neverForm} from './tab-pages.js';
import {readTabs} from './tab-pages.js';
import {readingNow} from './visit.js';
import {reportedIds} from './tab-pages.js';
import {sessionGet} from './tab-memory.js';
import {settings} from './flow.js';
import {stopFromApp} from './stop.js';
import {backgroundMayFill, pollBackgroundApply} from './background-apply.js';
import {afterOwnSubmit} from './after-submit.js';
import {isStopped} from './stop-state.js';
import {mayReloadSelf} from './self-reload.js';
import {anotherWorks, answerCopies, keepCopies} from './one-copy.js';
import {askStore, standingOf, storeCopy, storeTarget, watchStore} from './store-update.js';

// The sites this extension was reading before its worker started again, read again from where each tab is (see reportTabs). Moved out of reportTabs as is (17 Dec 2026), to keep it under the complexity limit.
async function readAgain(reread) {
  for (const {tab, ticket, mark} of Array.isArray(reread) ? reread : []) {
    const open = await chrome.tabs.get(Number(tab)).catch(() => null);
    if (open?.url && /^https?:/.test(open.url) && /^jp-(read(-filter)?|posting)$/.test(String(mark)) && /^[a-z0-9]{4,16}$/.test(String(ticket))) {
      autoRead(open.id, `${open.url.split('#')[0]}#${mark}-${ticket}`);
    }
  }
}

export function createTabReport(ctx) {
  const {WORKER, armedLogged, bootId, fillsNow, jobOf, keepMemory, newer, readyHandoff, reportCorrections, started} = ctx;
  // The version this copy runs: the manifest's, or the one it last reloaded itself for when that is higher. A development copy (Chrome loads the checkout's extension/) keeps the manifest's
  // base version ("0.9") while the app reports a stamped one (desktop/lib/server-env.js latestExtension); after the reload it must not look stale (15 Oct 2026: a pulled change never reached it).
  // Why (7 Nov 2026, owner's 0.9.13 retest): this value was also the version the app was TOLD, so a reload that left the manifest old kept reporting the new one and nothing said the extension was old;
  // the app is now told the manifest's version and `reloadedFor` apart, and only a development copy counts the reload (desktop/lib/extension-version.js).
  const runningVersion = async () => {
    const manifest = chrome.runtime.getManifest().version, {reloadedFor} = await chrome.storage.local.get('reloadedFor');
    return {manifest, reloadedFor: reloadedFor || '', running: reloadedFor && newer(reloadedFor, manifest) ? reloadedFor : manifest};   // `running` only decides when to reload again; the app is told the manifest's (desktop/lib/extension-version.js)
  };
  const retry = createReportRetry(), reportAgain = () => reportTabs();   // the app did not answer (it is closed or starting): asked again every few seconds, so a restarted app hears Chrome at once (report-retry.js)
  // Tell the Jobadabra app which job pages are open, so its Jobs list shows "Opened in Chrome" only while they are.
  async function reportTabs() {
    const config = await settings();
    if (config.workerUrl && !config.workerUrl.startsWith('http://127.0.0.1')) return;  // your own Worker: no app here
    const open = await chrome.tabs.query({url: JOB_SITES});
    const urls = open.map(tab => tab.url);
    const stored = await sessionGet(null).catch(() => ({}));
    const armedIds = Object.keys(stored).filter(key => key.startsWith('armed:') && stored[key]).map(key => Number(key.slice(6))).filter(Number.isInteger);
    const every = await chrome.tabs.query({});
    // Read sites: the tabs reading a site, by ticket, so the app sees each one open and notices one you closed (as for a form tab).
    const kept = Object.fromEntries(Object.keys(stored).filter(key => key.startsWith('read:')).map(key => [Number(key.slice(5)), stored[key]]));
    const {reading, mark} = readTabs(every, kept);
    if (Object.keys(mark).length) await chrome.storage.session.set(Object.fromEntries(Object.entries(mark).map(([id, ticket]) => [`read:${id}`, ticket]))).catch(() => {});
    // Why (10 Dec 2026, owner: a stopped sign-up tab showed "The form tab was closed" while open): a tab Stop cleared is still the app's (stop.js `stoppedTab:`), so it stays
    // in the report of open tabs; it is not armed, so nothing is read or done on it (no corrections below).
    const stoppedIds = Object.keys(stored).filter(key => key.startsWith('stoppedTab:') && stored[key]).map(key => Number(key.slice(11))).filter(Number.isInteger);
    const ids = reportedIds({jobSiteIds: open.map(tab => tab.id), armedIds: [...armedIds, ...stoppedIds, ...Object.values(reading)], existingIds: every.map(tab => tab.id)});
    for (const id of armedIds) reportCorrections(config, id);
    // Which tabs exist (ids), and which browser run they belong to: Chrome numbers tabs again after a restart.
    const boot = await bootId(), browser = await browserId();
    // Doubles as the connection check (reconnecting by itself, see api()): a red ! on the icon while it fails.
    try {
      // Which session each open tab belongs to, from the tabs' own memory: the app binds a session to its tab from this alone, so it never
      // has to guess by address (a restarted app, a form on another site than the posting).
      const alive = new Set(every.map(tab => tab.id));
      const sessions = Object.fromEntries(Object.entries(stored).filter(([key, id]) => /^session:\d+$/.test(key) && id && alive.has(Number(key.slice(8))))
        .map(([key, id]) => [key.slice(8), String(id)]));
      const {manifest, reloadedFor: reloaded, running} = await runningVersion();
      // Why (#2536; names renamed 1 Nov 2026): the launcher sets this marker on its owned copy; the app's Chrome version notes must never use that copy's check-in.
      const owned = globalThis.__jobadabraBackgroundOwned === true;
      const answer = await api(config, '/extension/tabs', {method: 'POST', body: JSON.stringify({urls, ids, boot, browser, worker: WORKER, reading, sessions, version: manifest, reloadedFor: reloaded, owned, resting: await anotherWorks()})});
      connected(true);
      retry.ok();
      await keepCopies(answer?.copies);
      await stopFromApp(answer);   // the app's Stop button reaches a tab with no panel too (stop.js); before the poll, which a busy app may hold for 40 s (19 Dec 2026)
      await pollBackgroundApply(config);
      await chrome.storage.local.set({appBuild: answer?.build ? {...answer.build, version: manifest} : null}).catch(() => {});   // what the panel shows: the commit this copy runs, and the fixes it lacks (desktop/lib/build-state.js)
      // Sites this extension was reading before it started again (a reload, an update, Chrome stopping its worker): read again from where each
      // tab is, under the mark it was opened with (desktop/lib/visits.js noteTabs; 7 Oct 2026: a reload left 3 of 5 sites "stopped answering").
      await readAgain(answer?.reread);
      // The app has a newer copy of this extension (its folder was updated): load it. Once per version, so a copy
      // that can't update (a store install) doesn't reload over and over.
      // Never while a form is being filled (fillsNow) or a site is being read: a reload ends every reading at once (7 Oct 2026: an update landed mid-run and a site died); the next
      // report after the last one ends does it.
      // Why (2026-10-28, e2e proof of Background automation): the hidden browser's copy never reloads (extension/self-reload.js): Chrome disables a reloaded unpacked extension there.
      const {reloadedFor} = await chrome.storage.local.get('reloadedFor');
      // Why (12 Dec 2026, owner: the extension must follow the app): a store copy asks Chrome for the update and reloads only for one Chrome has downloaded (store-update.js); the app's version alone would reload the same old files.
      const store = storeCopy(chrome.runtime.getManifest());
      if (store) askStore({latest: answer?.latest, running: manifest, newer}).then(status => status && decide('worker', `asked the store for ${answer.latest}: ${status}`)).catch(error => decide('worker', `the store could not be asked: ${error.message}`));
      const checkout = /^\d+\.\d+$/.test(manifest);   // a checkout keeps the base version ("0.9"); only it counts the version it reloaded for, as in the app (desktop/lib/extension-version.js)
      const {storeAsked, storeReady} = await chrome.storage.local.get(['storeAsked', 'storeReady']);
      await chrome.storage.local.set({versionStanding: {version: manifest, standing: standingOf({latest: answer?.latest, running: checkout ? running : manifest, store, asked: storeAsked, ready: storeReady, newer})}});   // what the settings page shows (options.js)
      const target = store ? await storeTarget(manifest) : {latest: answer?.latest, running, reloadedFor};
      if (mayReloadSelf({...target, busy: readingNow() || fillsNow.size > 0, owned: globalThis.__jobadabraBackgroundOwned === true, newer})) {
        await chrome.storage.local.set(store ? {storeLoaded: target.latest} : {reloadedFor: target.latest});
        await keepMemory().catch(() => {});   // the newest copy of the tabs' memory: the tabs outlive the reload (extension/tab-memory.js)
        await decide('worker', `reloading for version ${target.latest}`);
        chrome.runtime.reload();
      }
    } catch (error) {
      connected(false, error.status ? 'error.notConnected' : 'error.noApp');
      retry.failed(reportAgain, error);   // no answer at all; a refusal (a 401) is not asked again sooner (report-retry.js)
    }
  }

  // The panel asks which build this copy is (extension/review.js foot) and can ask it to load the newer copy the app already has.
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type === 'panelBuild' && sender.tab) { chrome.storage.local.get('appBuild').then(({appBuild}) => reply(appBuild || null), () => reply(null)); return true; }
    if (message?.type === 'panelReload' && sender.tab) {
      if (!mayReloadSelf({panel: true, owned: globalThis.__jobadabraBackgroundOwned === true})) { reply({ok: false}); return false; }   // the hidden browser's copy never reloads (extension/self-reload.js)
      keepMemory().catch(() => {}).then(() => { reply({ok: true}); chrome.runtime.reload(); }); return true; }
    return undefined;
  });

  function connected(ok, whyKey = '') {
    chrome.action.setBadgeText({text: ok ? '' : '!'}).catch(() => {});
    chrome.action.setTitle({title: ok ? 'Jobadabra' : `Jobadabra: ${displayText(whyKey)}`}).catch(() => {});
  }
  // A closed tab's id comes back for another tab: forget everything kept for it, so no fill and no submitted-check is
  // ever carried over to whatever opens next (tab-pages.js).
  // A refresh the person pressed is a new document: its page is looked at again (one fill per document, not one per page for the life of the tab; owner, 9 Oct 2026).
  chrome.webNavigation.onCommitted.addListener(details => {
    if (details.frameId !== 0 || details.transitionType !== 'reload') return;
    tabReloaded(details.tabId);
  });
  chrome.tabs.onRemoved.addListener(async tabId => {
    reportTabs();  // the app's session page learns that a form tab was closed without waiting for the 30 s report
    await chrome.storage.session.remove([...IDENTITY_KEYS(tabId), `role:${tabId}`, `armed:${tabId}`, `submit:${tabId}`, `judged:${tabId}`, `read:${tabId}`, `stoppedTab:${tabId}`]).catch(() => {});   // stoppedTab: a closed tab's id must not stay "open" for the next tab
    for (const mark of [...armedLogged]) if (mark.startsWith(`${tabId}:`)) armedLogged.delete(mark);
    // A closed tab's id is reused for the next tab. `started` holds that id as a number, so a string check never
    // matched it and the new tab was treated as already filled.
    for (const key of [...started]) {
      if (key === tabId || (typeof key === 'string' && key.startsWith(`${tabId} `))) started.delete(key);
    }
    reportTabs();
  });
  chrome.tabs.onUpdated.addListener((tabId, info) => { if (info.url || info.status === 'complete') reportTabs(); });
  chrome.runtime.onStartup.addListener(reportTabs);
  answerCopies();
  watchStore(reportTabs);   // Chrome downloaded a store update: loaded by this report, or by the first one after the fill ends
  // Also every 30 s, so an app started after the tabs were opened still learns about them. Only if it isn't there
  // already: creating an alarm that exists resets it, and this worker wakes far more often than every 30 s.
  ensureAlarm({get: name => chrome.alarms.get(name), create: (name, info) => chrome.alarms.create(name, info)});
  // Every 30 s: an armed page that finished loading and that nothing looked at (its load event came while the worker was starting, or before the tab was armed)
  // is looked at now. A page that has a fill state, or that `consider` already took, is left alone.
  async function considerMissed() {
    if (await anotherWorks()) return;
    const stored = await sessionGet(null).catch(() => ({}));
    for (const key of Object.keys(stored).filter(name => name.startsWith('armed:') && stored[name])) {
      const tab = await chrome.tabs.get(Number(key.slice(6))).catch(() => null);
      if (!tab || tab.status !== 'complete' || !/^https:/.test(tab.url || '') || neverForm(tab.url) || started.has(tab.id) || started.has(fillKey(tab.id, tab.url))) continue;
      const [row] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: () => document.documentElement?.dataset.jobpilottoFill || document.documentElement?.dataset.jobadabraFillId || ''}).catch(() => []);
      if (!row || row.result) continue;   // unreadable, or it already has a state
      // Why (owner's log, 23 Dec 2026): a form that was the person's to finish was looked at every 30 s for hours. The look returns at these before it marks the page as taken, so they are asked
      // here first; each tick asks again, and the page is looked at once it may be. (A confirmed Submit goes on once, to end its run.)
      const sent = await afterOwnSubmit(tab.id, tab.url);
      if (isStopped() || !(await backgroundMayFill(tab.id)) || sent === 'judging') continue;
      let host = '';
      try { host = new URL(tab.url).hostname; } catch { /* not a url */ }
      decide('fill', 'a loaded page nobody had looked at: looking now', {host});
      if (await readyHandoff.takeLate(tab.id, tab.url)) continue;   // Open in my browser: the night's page first, as on a load (ready-handoff.js); that load fills it
      await consider(tab, await jobOf(tab));
      if (sent === 'confirmed') started.add(fillKey(tab.id, tab.url));   // its run is ended: the page is done with, until it is loaded again
    }
  }
  chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'report-tabs') { reportTabs(); considerMissed(); } });
  reportTabs();
  return {reportTabs, considerMissed, connected};
}
