// Jobs: loading and reloading the list, adding jobs, init(); the pieces are jobs-state/-render/-fit/-lead/-questions.js. Guarded by: search-changed, live-status-line, live-count, activity-selection-kept tests.
import {watchSearchBox} from '../search-box-watch.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {askLinkedinOnPress} from './linkedin-consent.js';
import {badgeLabel} from '../badge-label.js';
import {setCount} from '../components.js';
import {applicationStats, inProcess, lastRunNew, sentBreakdown, jobCounts, statClick, takenDown, toReview} from '../jobs-view.js';
import {shared} from './shared.js';
import {tailoredNow} from '../score-gain.js';
import {keepRunLine} from '../run-lines.js';
import {refreshBusy, showSearchChanged, wireSearchChanged} from '../search-changed.js';
import {showProfileEmpty, wireProfileEmpty} from '../profile-empty.js';
import {followStart, refreshActivity, showSearchStatus} from './activity.js';
import {newWords} from '../new-words.js';
import {paintFindCardFirst, renderFindCard, showFindRefused, wireFindCard} from './jobs-find.js';
import {$, message, savedAgo} from './core.js';
import {refreshSessions, sessionJob, sessionList} from './sessions.js';
import {sayRefused, toastMessage} from './startup.js';
import {afterAdded, clearOpenJob} from './job-added.js';
import {addTone, addWords} from './add-result.js';
import {releaseOrder, scoreQueueLine} from './score-queue.js';
import {refusal} from '../refusal.js';
import {hostStats, snapshot} from '../intel.js';
import {searchSelect} from '../search-select.js';
import {jobsState, MORE, fullKey, startListRead} from './jobs-state.js';
import {openJobPanel} from './job-panel.js';
import {applySaved, renderJobs, renderStuck, showLoading} from './jobs-render.js';
import {watchStaleRows} from './jobs-stale-rows.js';
import {createReread} from './jobs-reread.js';
import {keepShown} from '../jobs-freshness.js';
import {scoreFirst} from './score-first.js';
import {noteOutdated, rescoreJob} from './rescore-run.js';
import {paintJobsSuggestionsFirst} from './focus-suggestions.js';
export {renderJobs} from './jobs-render.js';
document.addEventListener('apply-saved', event => applySaved(event.detail));   // Settings → Apply saved a mode: the rows' Apply button names it (apply-settings.js dispatches)
watchStaleRows(renderJobs);   // Jobs redraws on opening after a session changed behind it (pages/jobs-stale-rows.js)
window.addEventListener('claude-help', () => renderJobs());   // Settings' Claude switch: the job menus follow it (claude-help.js)
export {pageKey, fullKey} from './jobs-state.js';
export {openLogFor} from './jobs-lead.js';
export {openJobPanel};   // for pages that already import jobs.js (Interviews): no second import, no new cycle
import {wireLead} from './jobs-lead.js';
import {wireAdd} from './jobs-add.js';
import {loadQuestions} from './jobs-questions.js';
import {wireViews} from './jobs-views.js';
import {setFilters, wireFilterMenu} from './jobs-filter-menu.js';
import {wireExport} from './jobs-export.js';
import {countFor, soleFilter} from '../jobs-filters.js';
import {markReady, refreshReady} from './jobs-ready.js';
import {refreshOne} from './jobs-one.js';
import {storeName} from '../store-words.js';
import {jobWrites} from '../job-writes.js';
import {createListReload} from '../list-reload.js';
import {jobPlace} from '../targets.js';
import {wireApplyDialog} from './jobs-apply.js';
import {readThroughStep} from '../apply-readiness-read.js';
import {keepStored, readOf, wireTriage} from './jobs-triage.js';
import {wireAutoReady} from './jobs-auto-ready.js';
import {browserPress, leaveBrowser, needBrowser} from './browser-progress.js';
import {plainError} from '../run-warnings.js';
import {isOutdated} from '../errors.js';
import {showOutdatedJobs} from './jobs-outdated.js';
import {listedAsClosed} from '../open-to-apply.js';

// Every write that changes a job's stage or status ends in jobsChanged(row, patch): that row at once, then the list read again from the store
// (renderer/job-writes.js: a read older than the write is never painted). The other reads of the list go through writes.read for the same reason.
const writes = jobWrites({read: options => window.pilot.jobs(options), paint: fresh => { landList(fresh); renderJobs(); }});
// A342: after a stale or failed read the list is read again by itself until a fresh one lands (pages/jobs-reread.js); shared.jobsFresh lets Sent say "empty" only then.
const reread = createReread({read: () => writes.read(), land: fresh => { landList(fresh); renderFindCard(); renderJobs(); afterFresh(); }, log: (what, facts) => window.pilot.uiLog?.(what, facts)?.catch?.(() => {}),
  report: said => window.pilot.telemetryRecord?.('problem', said)?.catch?.(() => {}), store: () => (['sqlite', 'server'].includes(shared.state?.settings?.store) ? shared.state.settings.store : 'notion')});
export const jobsChanged = (job = null, patch = {}) => writes.changed(job, patch);
/** What main did to the list by itself: new open questions, a job it marked Applied (lib/server-env.js markApplied), a job saved or dismissed on the iPhone (lib/phone-presses.js), or old cancels it marked (lib/old-cancels.js): the page reads them again. */
export const hearMoves = () => window.pilot.onMoved(steps => {
  if (steps.includes('open questions')) loadQuestions({force: true});
  if (['applied', 'cancelled', 'phone'].some(step => steps.includes(step))) jobsChanged();
});
// An application started (Apply, a night's form, Start again, a batch): main marked its job Applying before answering, so the row says so at once
// and the list is read again (#1737: eight forms open, the chips said "Applying 0"). Guarded by test/guards/data/apply-starts-reread.test.js.
const BEFORE_APPLYING = new Set(['', 'Saved', 'Kit ready']);
export const startedApplying = (job = null) => jobsChanged(job, job && BEFORE_APPLYING.has(job.stage || '') ? {stage: 'Applying'} : {});

// Sites that often show a sign-in page instead of the posting (src/notion/ledger.py WALLED): read like any page, with fields for the text in case.
// After "Add a job" / "Applied elsewhere" worked: the dialog closes, a toast says the result and the job's drawer opens (renderer/pages/job-added.js); with
// `stay` (Applied elsewhere asks for the posting's text) it stays open with an "Open job" button in its actions row.
// The list is read again first, so the drawer gets the row the list shows; a job past the list's limit opens from the result alone.
async function linkToJob(dialogId, result, title, stay = false) {
  const added = result.job;
  await loadJobs().catch(() => {});   // a failed list read still closes, toasts and opens the drawer from the result alone
  // A worked add whose result names no job still closes and toasts; only the drawer and the button need the job.
  const job = !added?.jobUrl ? null : (shared.allJobs || []).find(row => row.url === added.jobUrl || (added.url && row.notion_url === added.url))
    || {url: added.jobUrl, title: added.title, notion_url: added.url};
  afterAdded({dialog: $(dialogId), job, openJob: openJobPanel, button: () => document.createElement('button'), label: t('pagesJobsFinal.openJob'), stay,
    say: () => toastMessage(t(title), result.text, {view: 'jobs'}, addTone(result) === 'warn' ? 'warn' : 'good')});
}

const WALLED = /(^|\.)(linkedin\.com|glassdoor\.[a-z.]+|indeed\.[a-z.]+|levels\.fyi|reddit\.com)$/i;

let everFresh = false;   // a fresh list (Notion answered) was shown since the app started: Sent may say it is empty (A342)
/**
 * The one way a list read from the engine reaches the screen, for every read: the start, a write's re-read, the live reload and the re-read loop (A342, Claude review on #5421).
 * A stale answer (Notion did not answer: the local fallback, with no sent dates) never replaces a list on screen, and the list is read again by itself; a fresh one is painted and marks
 * the list fresh. -> 'fresh' | 'stale' (painted, nothing better was on screen) | 'kept' (the list on screen stays) | '' (no list).
 */
function landList(fresh) {
  if (!fresh?.jobs) return '';
  const unreachable = t('pagesJobsFinal.notionUnreachable');
  if (keepShown(shared.allJobs, fresh)) {
    if (!$('jobs-stats').textContent.includes(unreachable)) $('jobs-stats').textContent += unreachable;
    reread.stale();
    return 'kept';
  }
  showOutdatedJobs(false);
  showJobsData(fresh);
  if (fresh.stale) { reread.stale(); return 'stale'; }
  everFresh = true;
  shared.jobsFresh = true;
  reread.done();   // reload.fresh() stays with the start and the re-read (afterFresh): from the live reload's own read it would drop a change owed meanwhile (Claude review on #5421)
  return 'fresh';
}
/** What follows a fresh list at the start, or the first fresh list after stale reads: the once-a-launch "sessions left open" question, and the counts the app sends. */
function afterFresh() {
  reload.fresh();   // from Notion now, not the cache: safe to ask about what's still Applying
  askAboutLeftOpen();
  // How the fit score relates to what became of each job, as counts per band and state (once a day; the app drops it if reports are off).
  if (shared.allJobs.length) window.pilot.intelSnapshot(snapshot(shared.allJobs), hostStats(shared.allJobs)).catch(() => {});
  if (shared.allJobs.length) window.pilot.benchmarkLines(shared.allJobs.map(job => job.url).filter(Boolean)).then(result => { jobsState.benchmarkText = result?.lines || {}; }).catch(() => {});
}
let leftOpenAsked = false;  // the start-up question about sessions left open was asked (once per launch)
/** Keeps the last runs answer (a failed read keeps the one before): the New card, its list, the header and the bottom bar read the latest run from it (jobs-view.js lastRunNew, lastSearchStart). */
async function refreshLastRun() {
  const runs = await window.pilot.runs().catch(() => null);
  if (runs) jobsState.lastRuns = runs;
}
export async function loadJobs() {
  const landed = startListRead();
  let landedAs = '';   // before the kept copy paints: a Start pressed on it waits for the fresh list (jobs-state.js)
  loadQuestions();
  showLoading();
  jobsState.jobsLoading = true;
  jobsState.claudeReady = (await window.pilot.claudeReady().catch(() => ({ok: false}))).ok;
  await refreshLastRun();
  try {
    // The last good list at once (lib/view-cache.js), then the fresh one from Notion replaces it.
    if (!shared.allJobs.length) {
      const saved = await window.pilot.cached('jobs');
      if (saved?.result?.jobs) { showJobsData(withoutProfileVerdict(saved.result)); jobsState.jobsLoading = false; renderJobs(); $('jobs-stats').textContent += t('pagesShortJobs.m204', {"savedAgo": savedAgo(saved.at)}); jobsState.jobsLoading = true; }
    }
    const fresh = await writes.read();
    // Why (A342, the owner's restart on 0.9.112): Notion's silence gave a fallback list with no sent dates, which replaced the saved copy and emptied Sent. landList keeps the list on screen then.
    if (fresh) landedAs = landList(fresh);  // from Notion now, not the cache: safe to ask about what's still Applying. null: a job was written meanwhile, its own read paints
    else await writes.settled();   // that write's reread paints the fresh list: a Start waits for it too (jobs-state.js)
  } catch (error) {
    if (isOutdated(error)) { shared.allJobs = []; showOutdatedJobs(true); $('jobs-stats').textContent = ''; }   // the app is older than its engine: the Restart card, not the saved list
    else { $('jobs-stats').textContent = plainError(t('pagesDynamicJobs.m241', {"message": error.message})); reread.stale(); }   // A342: a failed read is read again by itself
  }
  jobsState.jobsLoading = false;
  jobsState.jobsRead = true;   // read or failed: the Find jobs card stops waiting for the count
  shared.jobsFresh = everFresh;   // a list once fresh stays so: a later stale or null read keeps it (Claude review on #5421)
  landed();
  renderFindCard();
  renderJobs();
  if (landedAs === 'fresh') afterFresh();
}
// Once per launch, on fresh data: sessions left open by the last run whose jobs are still Applying. Keep them, go
// through them one by one (the "Did you submit?" question), or reset them all to Kit ready. A session whose job is
// already Applied never reaches here: main.js ends it as the job list is read (server.reconcileAppliedSessions).
async function askAboutLeftOpen() {
  if (leftOpenAsked || jobsState.jobsLoading || !shared.allJobs.length) return;
  await refreshSessions();
  const open = sessionList.filter(item => item.askAtStart && sessionJob(item).stage === 'Applying');
  leftOpenAsked = true;
  if (!open.length) return;
  const answer = await window.pilot.sessionsLeftOpen(open.map(item => item.id));
  if (answer?.kept) toastMessage(t('pagesShortJobs.m205', {"kept": answer.kept, count: answer.kept}),
    t('pagesDynamicJobs.m242', {count: answer.kept}), {view: 'sessions'}, 'good');
}
let jobsLimit = 200;
async function showMore() {
  const button = $('jobs-more');
  button.disabled = true;
  button.textContent = t('pagesCommon.loading');
  try {
    jobsLimit = shared.allJobs.length + MORE;
    landList(await writes.read({limit: jobsLimit}));
  } catch (error) {
    toastMessage(t('pagesJobsFinal.loadMoreFailed'), error.message, {view: 'jobs'}, 'bad');
  }
  button.disabled = false;
  renderJobs();
}
// A refresh's lines that change the list while it runs: jobs closed outside your search, scores written to Notion so far. The list is read again
// then, without the loading state, so the counts move as it works (owner, 7 Oct 2026: "I want to see the 2971 decrease live").
// Each scored job counts too (owner, 7 Oct 2026: the total stayed at 51 while a refresh scored). How often, and when nobody looks: renderer/list-reload.js.
export const LIST_CHANGED = /^First jobs: [1-9]\d* (?:found|scored)|^Jobs so far: [1-9]\d* new|^Closed [1-9]\d* job\(s\)|^Job Matches: \d+ created, \d+ updated \(so far\)|^Scored [1-9]\d* of \d+ job\(s\)$|^Score queue: done$|^Check queue: done$/;   // the last: the queue listed the jobs the search had no time to check (src/press/after_search.py)
const jobsShown = () => !document.querySelector('.view[data-view="jobs"]')?.hidden;
const reload = createListReload({
  seen: () => (document.hidden ? '' : jobsShown() ? 'page' : 'window'),
  read: async () => { const [fresh] = await Promise.all([writes.read(), refreshLastRun()]); if (landList(fresh)) renderJobs(); },   // the run's start too: a mid-run reload counts New since THIS run
});
export const jobsChangedElsewhere = () => reload.changed();   // another device wrote: the same quiet re-read as a run's (no loading state, filters and scroll kept)
for (const name of ['visibilitychange', 'page-opened']) document.addEventListener(name, () => reload.shown());
// Why (#2759, as strategy.js's saved copy): a saved list older than a Profile rebuild would bring "Your Profile is empty" back for the seconds before the fresh read; only the fresh read says it.
const withoutProfileVerdict = ({profile_empty, ...rest}) => rest;
/** Draws the list and its counts from `read`, what the engine answered (window.pilot.jobs, or the saved copy at start), with a closed posting listed as Closed; a new takedown is told once. */
export function showJobsData(read) {
  const data = {...read, jobs: (read.jobs || []).map(listedAsClosed)};
  jobsState.lastJobsData = data;
  renderFindCard();   // its count decides "empty" (no jobs yet)
  keepStored(data.jobs);   // each row's stored apply check, so a restart keeps "Needs you" and "Account needed" (lib/jobs-handlers.js)
  // "Your search changed" until a refresh has finished: the settings as they are now (a refresh that just ended set lastSearchAt).
  wireSearchChanged();
  window.pilot.state().then(state => { shared.state = state; showSearchChanged(state.settings); }).catch(() => {});
  if ('profile_empty' in data) showProfileEmpty(!!data.profile_empty);   // "Your Profile is empty, so fit scores are paused" (#2759): setup ends here
  {
    for (const job of takenDown(shared.allJobs, data.jobs)) {
      toastMessage(t('pagesJobsFinal.postingRemoved'), t('pagesDynamicJobs.m243', {"value1": job.company ? `${job.company} · ` : '', "value2": job.title || job.url}), jobPlace(job), 'warn');
    }
    shared.allJobs = data.jobs;
    noteOutdated(data.outdated);   // the scores from the previous strategy: Strategy's own count, kept by rescore-run.js (after the rows: its redraw reads them)
    markReady(data.jobs);   // the jobs the night filled, from the codes known so far
    refreshOne(() => renderJobs());
    refreshReady(data.jobs, () => renderJobs());   // then the app's answer; the list is drawn again when it differs
    document.dispatchEvent(new Event('menu:refresh'));   // pages/nav.js: Interviews appears with the first application
        // Total / high fit / new / companies count job matches; opportunities that found you are "In conversation".
    const count = jobCounts(data);   // one definition for every count (jobs-view.js), the Find jobs card's too
    // Why (owner, 8 Dec 2026: "Shorten the header line… Keep only: 1,657 new this week · ● checked 2:19 AM · 22 added"): the total is the Total matches card,
    // the hidden count is in the list bar (jobs-render.js). Find jobs is a plain button: every count lives in the notice bar (owner, 9 Dec 2026: "drop the pill").
    $('jobs-stats').textContent = [count.week ? t('pagesDynamicJobs.newThisWeek', {week: count.week.toLocaleString()}) : '',
      data.stale ? t('pagesJobsFinal.notionUnreachable').replace(/^ · /, '') : ''].filter(Boolean).join(' · ');   // about Notion
    $('jobs-stats').title = t('pagesDynamicJobs.m246', {"scored": count.scored}) + (data.filtered ? t('pagesDynamicJobs.m247', {"filtered": data.filtered}) : '');
    const totalBefore = $('stat-total').textContent, flash = setCount($('stat-total'), count.total);
    // Whether a person could see it (7 Oct 2026: "the flashing is not consistently working"): logs/app.log, area ui
    if (flash !== 'same') window.pilot.uiLog?.('Total matches changed', {from: totalBefore, to: count.total, flash,
      page: document.querySelector('.view[data-view="jobs"]')?.offsetParent ? 'jobs' : 'another page',
      window: document.visibilityState, focused: document.hasFocus(), reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches}).catch?.(() => {});
    const fresh = lastRunNew(jobsState.lastRuns, shared.allJobs);   // one meaning of "new" (owner, 8 Dec 2026): the header and the bottom bar say this too
    if (fresh) setCount($('stat-fresh'), fresh.strong ?? 0);   // New strong matches: the rows its click lists (byStat 'fresh'); no search known keeps the "–", never a made-up 0
    // The menu item counts the list as it opens ("New matches"), the number the list bar shows too. "New this week" is
    // a delta, not how many jobs there are: it goes in the tooltip and the line above the cards instead of the badge.
    const toReviewCount = toReview(shared.allJobs) + (data.review_beyond || 0);   // with the rows not loaded (a cut list)
    setCount($('nav-jobs-badge'), toReviewCount);
    Object.assign($('nav-jobs-badge'), {hidden: !toReviewCount, textContent: badgeLabel(toReviewCount),
      title: t('pagesDynamicJobs.m248', {"toReviewCount": toReviewCount, "week": count.week, count: toReviewCount})});
    const applications = applicationStats(shared.allJobs);
    setCount($('stat-applied'), countFor(shared.allJobs, 'applied'));   // the menu's own Applied rule (jobs-filters.js): the card's number is the rows its click shows
    setCount($('stat-interviews'), applications.interviews);
    $('stat-applied-sub').textContent = ` · ${t('pagesJobsFinal.appliedSub', sentBreakdown(shared.allJobs))}`;
    const talking = inProcess(shared.allJobs);
    document.querySelector('[data-stat="interviews"]').title = t('pagesDynamicJobs.m249', {"screening": talking.screening, "interviews": talking.interviews});
    document.querySelector('[data-stat="applied"]').title = t('pagesJobsFinal.appliedDefinition');
    document.querySelector('[data-stat="fresh"]').title = t('pagesJobsFinal.freshDefinition') + (fresh ? ` ${newWords(fresh)}.` : '');
    renderStuck();
    showSearchStatus().catch(() => {});   // a failed runs() read leaves the header as it was, never an unhandled rejection from the list paint; the header's "n added · n strong matches" reads the same lastRunNew once the list is here (activity-basics.js)
  }
}

// A kit's provenance, for its tag: "Current", "Drafted with earlier inputs" (which ones changed), or "Inputs unknown".

// A list of applications from elsewhere (a Focus funnel step): only those, whatever their status.
export function showJobsIn(label, urls, from = '') {
  jobsState.statFilter = {label, from, urls: new Set((urls || []).map(fullKey))};
  setFilters(['all']);
  $('filter-text').value = '';
  renderJobs();
}

// Run at start-up, in the order the window has always done it (app.js calls each page's init in turn).
// Refresh jobs, from any button that starts one (Refresh, "score the unscored", Strategy's Re-score them now): the header status
// shows "Refreshing jobs →", the run joins Recent activity, the list reloads after. Resolves when the search ends.
// why: what this refresh is for beyond finding jobs ({reason: 'rescore', count}), said on its row in Recent activity (main.js refresh).
// Every Find jobs press (the card, Refresh, Strategy, Re-score, Find employers, search changed) comes here. A refusal (no AI credit, trial over,
// Always on could not start it) is said on the Find jobs card, or in a pop-up when the card is not on screen (26 Oct 2026: the press was silent).
// -> the main process's answer.
// The plain Find jobs press while scores are from the previous strategy asks "Score first" (pages/score-first.js scoreFirst) before anything starts.
export async function startSearch(why = undefined) {
  const held = await scoreFirst(why, {search: startSearch, reload: loadJobs, toast: toastMessage});   // Find jobs only finds: with scores from the previous strategy it asks "Score first" (owner, 2 Nov 2026)
  return held || runSearch(why);
}
// The search itself, once the person went on (or nothing was outdated): the one place a refresh starts.
async function runSearch(why) {
  refreshBusy(true);   // "Your search changed": this refresh applies it
  $('refresh').disabled = true;
  showFindRefused(null);
  renderJobs();   // the empty list stops offering "Refresh jobs" while one runs
  const undo = followStart('search');
  setTimeout(() => { showSearchStatus(); refreshActivity(); window.pilot.runs().then(renderFindCard).catch(() => {}); }, 300);
  let result = null;
  try {
    result = await window.pilot.refresh(why).catch(error => ({ok: false, error: error.message}));
    const refused = refusal(result);
    if (refused) undo();
    // On the card when it is in view; elsewhere a pop-up. No AI credit or a Free AI line also opens the top-up dialog, which can press it again.
    if (refused && (!showFindRefused(refused) || refused.credit)) sayRefused(why?.reason === 'rescore' ? t('pagesFinalLabels.rescoreNotStarted') : why?.employers ? t('pagesFinalLabels.widerNotStarted') : t('pagesControlStatus.findNotStarted'), result, {place: {view: 'jobs'}, retry: () => startSearch(why)});
    if (result?.ok) askLinkedinOnPress(why);   // Why-changed (2 Jan 2027): the 1st and 2nd time while LinkedIn jobs is off (owner, 31 Oct 2026), but after the search: it covered a new person's first jobs
    return result;
  } finally {
    $('refresh').disabled = false;
    loadJobs();
    refreshActivity();
    showSearchStatus();
  }
}

/** A row's "Score" press: starts the scoring queue for the found jobs without a score (main: the 'refresh' channel's fixed reason 'score'); a refusal is said, never silent. */
export async function startScoreQueue({builtIn = false} = {}) {   // builtIn: on Built-in AI, this once
  // The panel follows the run it starts, as a search's press does (runSearch): the run card's "Use Built-in AI" and "Try again" showed the finished run's banner
  // with no change while the score ran (owner, 15 Dec 2026: "by clicking ... it should happen something. It should disappear this banner").
  const undo = followStart('today');   // the scoring queue's kind (lib/pipeline-tasks.js)
  setTimeout(refreshActivity, 300);
  const result = await window.pilot.refresh({reason: 'score', ...(builtIn ? {builtIn} : {})}).catch(error => ({ok: false, error: error.message}));
  if (refusal(result)) { undo(); sayRefused(t('pagesJobsHelp.queueNotStarted'), result, {place: {view: 'jobs'}}); }
  return result;
}

export async function init() {
  searchSelect($('lead-target'));
  paintJobsSuggestionsFirst();   // the Suggestions bar too, as last drawn (late-blocks.js)
  document.addEventListener('jobs-show-stuck', () => {   // the attention bar's "Show them" (pages/focus-suggestions.js RUN.show_stuck)
    jobsState.statFilter = 'stuck';
    setFilters(['all']);
    renderJobs();
  });
  $('sort-by').addEventListener('change', () => { releaseOrder(); renderJobs(); });   // the person re-sorts: the order held for the scoring queue ends
  wireFilterMenu();   // the one Show menu (pages/jobs-filter-menu.js): every filter, ticked together
  wireViews();   // saved views + List | Board (pages/jobs-views.js): they ask for a render through this event
  document.addEventListener('jobs-rerender', () => renderJobs());
  document.addEventListener('tailor-state', event => {   // a tailoring started or ended (renderer/tailor-run.js): its row says so; the list may have been read again meanwhile
    const {code, result} = event.detail || {}, job = (shared.allJobs || []).find(each => each.code === code);
    if (job && result?.ok) tailoredNow(job, result);
    renderJobs();
  });
  $('jobs-filter-clear').addEventListener('click', () => { jobsState.statFilter = null; renderJobs(); });
  $('jobs-filter-back').addEventListener('click', () => document.querySelector('.nav[data-view="focus"]').click());
  // The counters filter the list to the jobs they count, whatever their status (so the list matches the number);
  // clicking the active one again, or Total matches, shows every match.
  document.querySelectorAll('[data-stat]').forEach(card => card.addEventListener('click', () => {
    const kind = card.dataset.stat;
    const next = statClick(kind, typeof jobsState.statFilter === 'string' ? jobsState.statFilter : null, soleFilter(jobsState.filters));
    jobsState.statFilter = next.stat;
    setFilters([next.filter]);   // a counter is a selection of the menu: its own list

    if (kind === 'companies' && jobsState.statFilter) $('sort-by').value = 'company';
    renderJobs();
  }));
  // Add a job: one link, then the find path (read, score, Job Matches). It shows under New matches.
  $('jobs-more').addEventListener('click', showMore);
  wireExport();
  $('import-open').addEventListener('click', () => {
    message('import-message', '');
    clearOpenJob($('import-dialog'));
    $('import-go').disabled = false;
    $('import-dialog').showModal();
    $('import-url').focus();
  });
  $('import-go').addEventListener('click', async event => {
    event.preventDefault();
    const url = $('import-url').value.trim();
    clearOpenJob($('import-dialog'));
    if (!/^https?:\/\//.test(url)) { message('import-message', t('pagesJobsFinal.pasteLink'), 'error'); return; }
    $('import-go').disabled = true;
    message('import-message', t('pagesJobsFinal.readingScoring'), 'waiting');
    const answer = await window.pilot.importJob(url), result = {...answer, text: addWords(answer)};
    $('import-go').disabled = false;
    message('import-message', result.text, addTone(result));
    if (!result.ok) return;
    $('import-url').value = '';
    setFilters(['open']);
    await linkToJob('import-dialog', result, 'pagesJobsFinal.jobAdded');
  });
  // Applied elsewhere: tracked in Notion like /add, then shown in the list as Applied.
  const setAppliedOrigin = value => $('applied-origin').querySelectorAll('button').forEach(b => b.classList.toggle('is-active', b.dataset.origin === value));
  const appliedOrigin = () => $('applied-origin').querySelector('.is-active')?.dataset.origin || 'outbound';
  $('applied-origin').addEventListener('click', event => { const b = event.target.closest('[data-origin]'); if (b) setAppliedOrigin(b.dataset.origin); });
  $('applied-open').addEventListener('click', () => {
    const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);  // local day
    $('applied-when').value = today;
    $('applied-when').max = today;  // no future dates
    message('applied-message', '');
    clearOpenJob($('applied-dialog'));
    $('applied-go').disabled = false;
    $('applied-dialog').showModal();
    $('applied-url').focus();
  });
  $('applied-url').addEventListener('input', () => {
    let host = '';
    try { host = new URL($('applied-url').value.trim()).hostname; } catch {}
    $('applied-manual').hidden = !WALLED.test(host);
  });
  $('applied-go').addEventListener('click', async event => {
    event.preventDefault();
    const url = $('applied-url').value.trim();
    clearOpenJob($('applied-dialog'));
    if (!/^https?:\/\//.test(url)) { message('applied-message', t('pagesJobsFinal.pasteLink'), 'error'); return; }
    $('applied-go').disabled = true;
    message('applied-message', t('pagesDynamicJobs.m250', {"storeName": storeName()}), 'waiting');
    const day = $('applied-when').value;  // YYYY-MM-DD from the date picker
    if (!day) { message('applied-message', t('pagesJobsFinal.appliedDay'), 'error'); return; }
    const manual = !$('applied-manual').hidden;
    if (manual && !$('applied-title').value.trim()) { message('applied-message', t('pagesJobsFinal.addTitle'), 'error'); return; }
    const details = {...(manual ? {title: $('applied-title').value.trim(), company: $('applied-company').value.trim(), text: $('applied-text').value.trim()} : {}),
      ...(appliedOrigin() === 'inbound' ? {origin: 'inbound'} : {})};
    const result = await window.pilot.addApplied(url, $('applied-approx').checked ? t('pagesDynamicJobs.m251', {"day": day}) : day, details);
    $('applied-go').disabled = false;
    message('applied-message', result.text, result.ok ? 'ok' : 'error');
    if (!result.ok) return;
    if (/not scored yet/.test(result.text)) {   // the page's text was not read: ask for it here, the same Track it adds the fit score
      $('applied-manual').hidden = false;
      message('applied-message', result.text, 'ok');
      await linkToJob('applied-dialog', result, 'pagesJobsFinal.applicationTracked', true);
      return;
    }
    $('applied-url').value = ''; $('applied-approx').checked = false; setAppliedOrigin('outbound');
    ['applied-title', 'applied-company', 'applied-text'].forEach(id => { $(id).value = ''; });
    $('applied-manual').hidden = true;
    setFilters(['applied']);  // show it where it now is
    await linkToJob('applied-dialog', result, 'pagesJobsFinal.applicationTracked');
  });
  wireLead(toastMessage);
  wireAdd();
  $('filter-text').addEventListener('input', renderJobs);
  watchSearchBox($('filter-text'), (what, fields) => window.pilot.uiLog(what, fields));   // counts only, when letters typed do not arrive (search-box-watch.js)

  // ---------- questions to answer once ----------
  // The start-up move to Notion can finish after the first read: read them again then.
  hearMoves();

  window.pilot.onLog(line => {
    // A new run's first line starts a fresh live log. It does NOT clear the run you are looking at in Recent activity (6 Oct 2026: the Gmail check the app
    // starts by itself after launch switched the panel away from the run being read). Starting a run yourself clears it (Refresh, Check Gmail, View activity).
    if (shared.idleSeen || /^Searching job boards/.test(line)) { shared.logLines = []; shared.idleSeen = false; }
    keepRunLine(shared.logLines, line);   // as the app keeps it: the newest "Still running" of a row, the newest tick of each kind, every result
    refreshActivity();
    scoreQueueLine(line);   // the queue after a search: its state redraws the list (score-queue-state)
    if (LIST_CHANGED.test(line)) reload.changed();
  });
  // Running: its progress; done: the last Refresh jobs run itself, not whichever task happens to be running now. In Reports → Run history (owner, 4 Dec 2026:
  // the one-line status, red on a failed run, opens the run history), on that run.
  $('search-status').addEventListener('click', async () => {
    const {running, runs} = await window.pilot.runs();
    const searching = running && (running.kind || 'search') === 'search';
    const runId = searching ? null : (runs || []).find(run => (run.kind || 'search') === 'search')?.id ?? null;
    document.dispatchEvent(new CustomEvent('open-run-history', {detail: runId}));   // pages/runs-tab.js: an event, as importing it from here makes an import cycle
    refreshActivity();   // draws the selected run's detail
  });
  $('refresh').addEventListener('click', () => startSearch());
  wireFindCard(() => startSearch());
  paintFindCardFirst();

  wireProfileEmpty();
  document.addEventListener('rescore-state', () => renderJobs());   // the call, the card and the muted rows follow the one state
  document.addEventListener('score-queue-state', () => { renderJobs(); renderFindCard(); });   // the Find card's lead says the check runs (jobs-find.js)
  document.addEventListener('score-found-ask', () => startScoreQueue());   // ⌘K "Score found jobs" (pages/nav.js)
  // One job's Re-score, from its ring, its menu, its drawer and ⌘K.
  shared.rescoreJob = job => rescoreJob(job, {reload: loadJobs, toast: toastMessage, refuse: (title, result) => sayRefused(title, result, {place: {view: 'jobs'}}),
    fitOf: one => shared.allJobs.find(other => other.url === one.url)?.fit});
  shared.sayRefused = sayRefused;   // the job's panel says its refusals through it: importing startup.js there closed an import cycle
  shared.scoreFound = startScoreQueue;   // a row's "Score" press (pages/score-queue-draw.js)
  wireApplyDialog({startedApplying, openJob: openJobPanel});
  wireAutoReady({sessions: () => sessionList, readOf});   // the Ready to auto-apply filter's inputs (pages/jobs-auto-ready.js)
  wireTriage({read: job => readThroughStep(window.pilot, job), match: reads => window.pilot.applyReadinessMatch(reads), cancel: () => window.pilot.triageCancel(), rerender: () => renderJobs(), toast: toastMessage, onStep: fn => window.pilot.onTriageStep?.(fn), onStored: fn => window.pilot.onReadinessStored?.(fn), onAuto: fn => window.pilot.onAutoCheck?.(fn),
    browser: (box, waits) => needBrowser(box, {waits}), browserPress, leaveBrowser});
}

