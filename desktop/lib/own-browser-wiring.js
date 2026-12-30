// The app's side of own-browser-jobs.js: a job held at a robot check is moved to the app's own browser when its live preview is asked for, and the preview then reads that copy (spec 2026-12-23-check-from-the-phone-design.md, 3/4).
// The live view takes any CDP-shaped session (ready-fill/live.mjs): the own copy's address is `own-browser:<session>`, opened here; every other address goes to the hidden Chrome as before.
import path from 'node:path';
import {createOwnBrowserJobs, filledCount} from './own-browser-jobs.js';
import {ANSWER_MS, START_MS, createPageBrowser} from './page-browser/index.js';
import {reportProblem} from './problem-report.js';
import {keepForJob} from './ready-handoff.js';

const PREFIX = 'own-browser:';
// A move that did not happen, or a site that refused this browser too: logged and reported with its fixed code (renderer/state-checks.js 'own-browser-move'), so we know on any computer.
const NOT_MOVED = new Set(['not-opened', 'refused-move', 'less', 'refused']);
const SWEEP_MS = 30000;   // a sent or cancelled job's copy gives its place up
const LOOK_MS = 1500, STILL_LOOKS = 6, FILL_MS = 120000;   // once the fill has ended, 6 unchanged looks (9 s) are its last word; 2 min is a hang guard, not a speed limit
// The longest a move may take by the app's own hang guards: the browser's start, the page's opening, the fill, its last read. A test that waits for a move allows at least this.
export const MOVE_MS = 2 * START_MS + FILL_MS + ANSWER_MS;
// The states the extension writes on the page when its fill is over (extension/fill-flow.js writeState, stop.js). No mark, or "running": it has not ended.
const FILL_ENDED = new Set(['done', 'error', 'account', 'no-form', 'stopped']);
const FILL_STATE = `(() => { try { return JSON.parse(document.documentElement.dataset.jobpilottoFill).state; } catch { return ''; } })()`;
const fillEnded = async cdp => FILL_ENDED.has((await cdp.send('Runtime.evaluate', {expression: FILL_STATE, returnByValue: true}).catch(() => null))?.result?.value);

/** Pure: the reasons that move a held job: the site's robot check met during the fill (lib/check-resume.js). */
export const movesToOwn = background => background?.manualOverride === true && background?.reason === 'captcha_runtime';   // words-ok: our own hand-off reason id
// After a restart the own copy is gone and the job still says it is open there: it opens there again, filled (owner, 24 Dec 2026, "Reopen it there, filled (Recommended)"), unless Submit was pressed
// (then its card asks whether it was sent). Its hidden copy was closed at the move, so the extension fills it afresh from the job's answers, and nothing has to be matched.
/** Pure: whether the own copy of the session `row` may close: the session is gone, cancelled, or the site confirmed it. A Submit with no confirmation keeps its page, so the person can see it and answer
 * "Was it sent?"; nothing presses it again (the job is the person's, `opened_in_window`). */
export const doneWith = row => !row || !!row.outcome || !!row.cancelling || row.background?.state === 'receipt_confirmed';
/** Pure: a job marked open in Jobadabra's browser with no press, whose own copy this run of the app does not hold. */
export const reopensInOwn = background => background?.manualOverride === true && background?.reason === 'opened_in_window' && !background.submittedAt && !background.humanSubmittedAt;   // words-ok: our own hand-off reason id

/**
 * The own copy's fill, read until it holds `want` fields, or its fill ended and they stood still. `handoffOf(cdp)`: live.mjs's reader. -> the last hand-off read.
 * Why (beta of 30 Dec 2026, "less" on slow Macs): nothing is filled until the page has loaded and been judged (5-25 s on a first visit), and 9 unchanged seconds before that read as a finished fill.
 */
export async function waitFilled(cdp, want, {handoffOf, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), now = Date.now} = {}) {
  const until = now() + FILL_MS;
  let last = null, still = 0, count = -1;
  while (now() < until) {
    last = await handoffOf(cdp).catch(() => last);
    const got = filledCount(last);
    if (got >= want && want > 0) return last;
    still = got === count && await fillEnded(cdp) ? still + 1 : 0; count = got;
    if (still >= STILL_LOOKS) return last;
    await sleep(LOOK_MS);
  }
  return last;
}

/**
 * `folder`: where each own browser keeps its profile (one folder per session, never the app's); `record(id)` the session's row; `controller()` the background controller (page, handOver);
 * `readHidden(address)` live-view-handlers.js readHandoff; `report(id)` redraws the session's row; `packaged`: app.isPackaged (how the second process starts, and no practice switch). -> {jobs, page(heldPage), openCdp(openCdp)}: the live view's own page and session readers.
 */
export function wireOwnBrowser({folder, record, controller, readHidden, handoffOf, port, token, log, report = () => {}, packaged = false, execPath = process.execPath}) {
  const jobs = createOwnBrowserJobs({
    makeBrowser: id => createPageBrowser({folder: path.join(folder, String(id).replace(/[^\w-]/g, '_')), packaged, execPath, log: (what, facts) => log('apply', `own browser: ${what}`, {session: id, ...facts})}),
    readHidden: async id => { const address = await controller().page(id).catch(() => null); return address ? readHidden(address) : null; },
    keep: keepForJob, waitFilled: (cdp, want) => waitFilled(cdp, want, {handoffOf}),
    handOver: (id, reason) => controller().handOver(id, async () => null, reason), port, token, log,
    atCheck: id => { const now = record(id)?.background; return movesToOwn(now) || reopensInOwn(now); },
    told: (id, state, raw) => {
      if (NOT_MOVED.has(raw)) reportProblem({key: id, signal: 'state', check: 'own-browser-move', code: raw});
      const row = record(id); if (!row?.background) return; row.background.ownBrowser = state; report(id);
    },   // kept on the row through each poll (controller cache)
  });
  if (process.env.JOBADABRA_E2E) globalThis.__jpOwnBrowser = jobs;   // the apply suite reads the own copy's answers and counts the copies: that process has no debugging port
  // One start per job, so a second ask while it opens waits for the same one.
  const starts = new Map();
  const start = (id, item) => {
    if (!starts.has(id)) starts.set(id, jobs.start(item).catch(error => log('apply', 'own browser: the move failed', {session: id, error: String(error?.message || error).slice(0, 200)})).finally(() => starts.delete(id)));
    return starts.get(id);
  };
  // `opening`: the panel asks to watch the page; only that moves or reopens (owner, 30 Dec 2026: "when its panel is opened"). `probe`: is there a page? Asked by closed drawers and rows, so it starts nothing.
  // Why (30 Dec 2026, the apply suite's restart step): both moved the job, so after a restart the employer's site opened before any panel.
  const page = heldPage => async (id, {opening = false, probe = false} = {}) => {
    if (jobs.shown(id)) return `${PREFIX}${id}`;
    const row = record(id), moved = !!row?.url && reopensInOwn(row.background);
    if (moved && probe) return `${PREFIX}${id}`;
    if (opening && (moved || (row?.url && movesToOwn(row.background)))) {
      const started = start(id, {id, url: row.url, moved});
      if (moved) { await started; if (jobs.shown(id)) return `${PREFIX}${id}`; }   // no hidden copy to show meanwhile
    }
    return heldPage(id);   // the hidden copy until the own one is shown
  };
  const openCdp = open => async address => {
    if (!String(address).startsWith(PREFIX)) return open(address);
    const cdp = jobs.cdpOf(String(address).slice(PREFIX.length));
    if (!cdp) throw new Error('This form is no longer open in Jobadabra\'s browser.');
    return {...cdp, detach: async () => {}};   // the view lets go; the page stays until it is sent or cancelled (own-browser-jobs.js end)
  };
  const sweep = setInterval(() => { for (const id of jobs.openIds()) if (doneWith(record(id))) void jobs.end(id); }, SWEEP_MS);
  sweep.unref?.();
  return {jobs, page, openCdp, stop: () => clearInterval(sweep)};
}
