// After each Find jobs, the app checks up to 5 new Strong (70+) matches not checked yet, in the background, one at a time (plan 3/3, the Jobs check).
// Why (19 Dec 2026, owner, asked via AskUserQuestion: "Up to 5 new 70+ (Recommended)"; told the cost, "As designed, 5 jobs (Recommended)"): a job is ready to auto-apply
// only once its form was checked, and nobody pressed Check jobs after a search, so the "Ready to auto-apply" filter stayed empty. Each check is Check jobs' own
// (lib/apply-readiness.js checkOne: the kit when missing, about $0.05 and 40 s; one read of the form in the hidden browser; its questions matched), so 5 cost about $0.25.
// Invariants: never two at once, never while the person's own check runs (askedNow), never without Jobadabra's browser (the read says 'noBrowser' before any kit is drafted);
// a Stop (the Check jobs dialog's, through triageCancel) ends it; a gate (no AI, Notion, the allowance) ends it; each job is tried once (settings.autoCheck.tried).
// Pick: lib/scheduled-apply.js mayTake (70+, not LinkedIn, open, startable, no application open), new (unreviewed) and with no stored check. Guard: test/unit/main/auto-check.test.js.
import {mayTake} from './scheduled-apply.js';
import {rowCheck} from './apply-readiness.js';
import {applyOf} from '../renderer/apply-settings-model.js';

export const MAX = 5;
const KEEP = 500;   // tried links kept in settings
const NOT_NOW = new Set(['noBrowser', 'busy', 'offline']);   // the read never ran: the job stays for the next search

/** The jobs to check after a search: new Strong matches with no check, not tried before, best first, at most MAX. Pure. */
export const due = (jobs, {tried = [], open = () => false, allowIneligible = false} = {}) =>
  mayTake(jobs, {taken: tried, open, allowIneligible}).filter(job => job.status === 'unreviewed' && !(job.check || rowCheck(job)) && job.code)
    .sort((a, b) => (b.fit ?? 0) - (a.fit ?? 0)).slice(0, MAX);

/**
 * `readiness`: lib/apply-readiness.js; `list(storage)` → {jobs}; `open(url)`: an application is open for it; `progress(state)`: told to the window ({running, total, seen, url}).
 * Returns afterSearch(): checks the due jobs, one at a time → the links checked.
 */
export function createAutoCheck({storage, readiness, list, open = () => false, progress = () => {}, log = () => {}}) {
  let running = false;
  const tried = () => storage.settings().autoCheck?.tried || [];
  const remember = url => storage.saveSettings({autoCheck: {...(storage.settings().autoCheck || {}), tried: [...tried().filter(one => one !== url), url].slice(-KEEP)}});
  return async function afterSearch() {
    if (running || readiness?.askedNow?.()) return [];
    running = true;
    const checked = [];
    try {
      const {jobs = []} = await list(storage) || {};
      const picks = due(jobs, {tried: tried(), open, allowIneligible: applyOf(storage.settings()).allowIneligible});
      if (!picks.length) return checked;
      log('apply', 'auto-check: checking new strong matches', {count: picks.length});
      for (const [index, job] of picks.entries()) {
        if (index && readiness.askedNow?.()) break;   // the person started their own check meanwhile: theirs goes first, the rest wait for the next search
        progress({running: true, total: picks.length, seen: index, url: job.url});
        const done = await readiness.checkOne({url: job.url, code: job.code, title: job.title, kit: job.kit === true, posted_at: job.posted_at || ''}, {schedule: true, form: true}).catch(() => null);
        if (!done || done.cancelled) break;   // a Stop
        if (done.kit?.refused === true) { log('apply', 'auto-check: a gate stopped it', {}); break; }   // no AI, Notion, the allowance: the next job would stop the same way
        if (NOT_NOW.has(done.check?.why)) break;   // no browser, no network, or it is busy: nothing was read or drafted, and the job stays for the next search
        remember(job.url);
        checked.push(job.url);
      }
      return checked;
    } finally {
      running = false;
      progress({running: false, total: 0, seen: 0, url: ''});
    }
  };
}
