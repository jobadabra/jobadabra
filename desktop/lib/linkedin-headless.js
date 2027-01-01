// LinkedIn jobs on every Find jobs, PR 2/3 (owner, 31 Oct 2026: "Every Find jobs, if the user is logged in via Linkedin Jobs, should search and scrape jobs, using the
// user's login" … "but headlessly"; spec docs/superpowers/specs/2026-10-31-linkedin-headless-design.md). The step: the person's LinkedIn session (copied from their Chrome by the
// extension, kept in the Keychain: lib/linkedin-session.js, copied again at each press: lib/linkedin-refresh.js) goes into the app's OWN hidden browser for the read and leaves it again on every way out; up to 3 searches,
// one after another, read passively by the owned browser's extension (extension/visit.js). It never solves a check, types a password or changes the browser's identity;
// a sign-in page, a check or a 401/403/429/999 ends it with no retry (a 429 also pauses LinkedIn for a day). Guard: test/unit/main/linkedin-headless.test.js.
// Invariant: the session value is only ever in the `Storage.setCookies` call; not in a line, a result, an error or a log.
import * as realSession from './linkedin-session.js';
import {openCdpSession} from './cdp-session.js';
import {clearJar, jar} from './linkedin-jar.js';

export const SEARCHES = 3, PAGES = 3;
const LIMITED = new Set([401, 403, 429, 999]);   // 999 is the status LinkedIn answers automated reads with
const DAY_MS = 24 * 3600 * 1000;
const WORDS = {
  'no-session': 'LinkedIn: sign in to LinkedIn in Chrome (⌘K → Renew LinkedIn sign-in), then press Find jobs',
  'no-browser': 'LinkedIn: download Jobadabra\'s browser (one time) to read LinkedIn in the background',
  'signed-out': 'LinkedIn: sign in again in Chrome (⌘K → Renew LinkedIn sign-in), then press Find jobs',
  check: 'LinkedIn asked for a check: not answered, nothing more is read this time',
  limited: 'LinkedIn asked us to slow down: left alone for now',
  failed: 'LinkedIn: could not be read this time',
  stopped: 'LinkedIn: stopped',
};
// A tab opened blank, watched, then sent to the marked address: the extension reads it (extension/background.js #jp-read-<ticket>); the status watch also covers requests that draw the list.
function tabOpener({browser, openCdp, end, tabs, sessions, seen}) {
  return url => {
    const ticket = /-([a-z0-9]+)$/.exec(url)?.[1], start = url.split('#')[0];
    const stop = why => end({url: start, ticket, jobs: 0, added: 0, pages: 0, stopped: why});
    const site = new URL(start).hostname.replace(/^www\./, '');
    const limited = ({type, response} = {}) => {
      // Why (#3710): the list may load separately, but an image or third-party frame cannot pause searches for a day.
      if (!LIMITED.has(response?.status) || seen.status || !['Document', 'XHR', 'Fetch'].includes(type)) return;
      const host = new URL(response.url).hostname;
      if (host !== site && !host.endsWith(`.${site}`)) return;
      seen.status = response.status;
      stop('LinkedIn asked us to slow down');
    };
    (async () => {
      const {targetId} = await browser.send('Target.createTarget', {url: 'about:blank'});
      tabs.push(targetId);
      const cdp = await openCdp(await browser.targetSocket(targetId));
      sessions.push(cdp);
      cdp.on('Network.responseReceived', limited);
      await cdp.send('Network.enable');
      await cdp.send('Page.navigate', {url});
    })().catch(() => stop('the background browser could not open the page'));
    return {ok: true};
  };
}

/** Why a read ends after one search, or null to go on: the 429-style status the tab saw, a sign-in page or a redirect loop, a check page (the extension's page kind, not words), or Stop. */
export function endOf(result, seen, signal) {
  if (seen.status) return 'limited';
  if (result?.blocked === 'login') return 'signed-out';
  // Why (14 Nov 2026, the twin: 3 of 3 searches looped, "www.linkedin.com redirected you too many times"): LinkedIn sends a kept session it no longer accepts round in a redirect loop
  // instead of to its sign-in page; the person's fix is the same (renew the sign-in), so is the verdict, and the read stops with no retry.
  if (result?.unreachable === 'TOO_MANY_REDIRECTS') return 'signed-out';
  if (result?.blocked === 'check') return 'check';
  return signal?.aborted || result?.why === 'Stopped by you' ? 'stopped' : null;
}

// Every gate before anything is started; -> {state, jobs} to stop here, or {session} to go on.
function gate({storage, browser, signal, now, readSession}) {
  if (!realSession.state(storage).on) return {state: 'off', jobs: 0, quiet: true};
  if (!realSession.signedIn(storage)) return {state: 'no-session', jobs: 0};   // on, but its sign-in was lost: inactive until renewed, nothing is opened
  if (signal?.aborted) return {state: 'stopped', jobs: 0};
  if (realSession.pausedUntil(storage) > now()) return {state: 'limited', jobs: 0};
  const session = readSession();
  if (!session?.li_at) return {state: 'no-session', jobs: 0};
  return browser.ready() ? {session} : {state: 'no-browser', jobs: 0};
}

async function readAll(total, {list, run, openTab, signal, tee, pause, seen, closeTabs}) {
  for (const [index, search] of list.entries()) {
    if (signal?.aborted) { total.verdict = 'stopped'; break; }
    if (index) await pause(3000 + Math.random() * 2000);   // pace separate searches
    if (signal?.aborted || seen.status) { total.verdict = seen.status ? 'limited' : 'stopped'; break; }
    tee(`LinkedIn: reading search ${index + 1} of ${list.length}`);
    const [result] = await run([{name: search.name, url: search.url, place: search.place || ''}], {atOnce: 1, filter: false, maxPages: PAGES, openTab, signal,
      tee: line => { if (/^\s*[✓✗]/.test(line)) tee(line); }, waitMs: 40000, quietMs: 30000, siteMs: 75000});
    await closeTabs();
    total.jobs += result?.jobs || 0; total.fits += result?.fits || 0; total.read += 1; total.answered += result?.ok ? 1 : 0;
    const ended = endOf(result, seen, signal);
    if (ended) { total.verdict = ended; break; }
  }
  // Why (#3710, owner: "I never saw a LinkedIn job"; press of 12 Nov 2026): a search is answered only when a page was read (or its list was read empty), not when the extension merely said it had the tab
  // (visits.js sets `answered` on any step, so 3 tabs that never loaded said done / "none new"); when none answered the read failed (a lane's done / cut / failed).
  if (total.verdict === 'done' && total.read && !total.answered) total.verdict = 'failed';
}

/**
 * Read the person's LinkedIn searches in the owned browser. Every seam is injected (browser, CDP opener, runAll, `end` = visits.done, session reader, pause).
 * -> {state: 'off'|'no-session'|'no-browser'|'done'|'signed-out'|'check'|'limited'|'stopped'|'failed', jobs, read?, of?, pauseUntil?}; the caller records it (linkedin-session.js noteRun).
 */
export async function linkedinStep({storage, browser, openCdp = openCdpSession, run, end, tee = () => {}, signal = null, now = Date.now, searches, readSession = realSession.readSession,
  port, token, refresh = null, opening = () => true, pause = ms => new Promise(resolve => setTimeout(resolve, ms))}) {
  const say = state => { if (WORDS[state]) tee(WORDS[state]); return {state, jobs: 0}; };
  // Why (#2731, spec Behaviour 1): the Keychain copy is only as fresh as the last time the extension copied it, so a press asks for a new one first (lib/linkedin-refresh.js); only when the read can happen.
  if (refresh && realSession.state(storage).on && !signal?.aborted && realSession.pausedUntil(storage) <= now() && browser.ready()) await refresh({signal, say: tee}).catch(() => {});
  const gated = gate({storage, browser, signal, now, readSession});
  if (!gated.session) return gated.quiet ? {state: 'off', jobs: 0} : say(gated.state);
  try { await browser.start({port, token: typeof token === 'function' ? token() : token}); } catch (error) { return say(error?.code === 'BACKGROUND_BROWSER_MISSING' ? 'no-browser' : 'failed'); }
  const list = (await searches().catch(() => [])).slice(0, SEARCHES);
  if (!list.length) { tee('LinkedIn: no search to read for your strategy'); return {state: 'done', jobs: 0, read: 0, of: 0}; }
  if (!opening()) return {state: 'off', jobs: 0};   // LinkedIn is opened from here on: a scheduled read counts its turn now (lib/search-beside.js linkedinTurn)
  const cookies = Object.entries(gated.session), tabs = [], sessions = [], seen = {status: 0};
  const closeTabs = async () => { for (const id of tabs.splice(0)) await browser.send('Target.closeTarget', {targetId: id}).catch(() => {}); for (const cdp of sessions.splice(0)) await cdp.detach().catch(() => {}); };
  const openTab = tabOpener({browser, openCdp, end, tabs, sessions, seen});
  const total = {jobs: 0, fits: 0, read: 0, answered: 0, verdict: 'done'};
  try {
    await browser.send('Storage.setCookies', {cookies: jar(cookies, now(), false)});
    await readAll(total, {list, run, openTab, signal, tee, pause, seen, closeTabs});
  } catch { total.verdict = 'failed'; } finally {
    await closeTabs();
    await clearJar(browser, cookies, now()).catch(() => { total.verdict = 'failed'; });   // the session leaves the browser, whatever ended the step
  }
  const {jobs, fits, read, verdict} = total;
  const out = {state: verdict, jobs, fits, read, of: list.length, ...(seen.status === 429 ? {pauseUntil: new Date(now() + DAY_MS).toISOString()} : {})};
  if (jobs || verdict === 'done') tee(readSummary(jobs, fits));
  if (verdict !== 'done') say(verdict);
  return out;
}

function readSummary(jobs, fits) {
  const reason = !jobs ? 'the search returned an empty list' : fits ? 'matched your role and place' : 'no role and place match';
  return `LinkedIn: ${jobs} job${jobs === 1 ? '' : 's'} read, kept ${fits} for scoring (${reason})`;
}
