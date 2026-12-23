// Recent activity: the header filter, the open/close of the panel and the run announcements.
// Split out of activity.js as a pure move. Guarded by the tests that read the activity-*.js sources (desktop/test/activity-source.js) and the e2e activity suites.
import {date as displayDate} from '../../i18n/format.js';
import '../../i18n/screens-pages.js';
import {getLocale, t} from '../../i18n/index.js';
import {asSentence, completionText, warnedWords} from '../../i18n/completion-notices.js';
import {stopToast} from '../../i18n/ai-stop-words.js';
import {scheduledTarget, scheduledWords} from '../../i18n/scheduled-words.js';
import {claimOverlay, registerOverlay, releaseOverlay} from '../overlay-slot.js';
import {humanError} from '../run-warnings.js';
import {aiLimitHead, deliveryHead, doneTitle, notChecked, partialSearch, runWarned, silentWho} from '../run-status.js';
import {shared} from './shared.js';
import {aiStop} from '../ai-stop.js';
import {$, aiReady, show} from './core.js';
import {startingRun} from '../run-pick.js';
import {panelClosed, panelOpened, remembered} from './nav.js';
import {toastMessage} from './startup.js';
import {renderDraft, showDraftIntro} from './strategy-review.js';
import {goStep} from './wizard.js';
import {showCvEmail} from './cv-email-consent.js';
import {CV_FILES} from '../cv-files.js';
import {rerunSites} from '../visits-card.js';
import {KIND, kindOf, nameOf, capital, outcome, refreshGmailConnection, runButton} from './activity-basics.js';
import {lastActivity, renderActivity} from './activity-render.js';
import {mountInDrawer, pinDefault, runsTabShown, showRunsTab} from './runs-tab.js';
import {runTone, slotOf} from '../toast-tone.js';
import {toggleWords} from '../bar-view.js';
// The chevron says what it does: open the panel, or close it.
export function barLabel() {
  const words = toggleWords(!$('activity-panel').hidden);
  $('activity-toggle').title = words; $('activity-toggle').setAttribute('aria-label', words);
}
// fromHistory: ⌘← / ⌘→ opened or closed it (pages/nav.js); anything else is a step of its own there.
// The panel, and the run it shows, kept for a reload (⌘R) beside the page (pages/nav.js remembered; owner, 8 Oct 2026: "preserve the Recent
// activity modal being open after Cmd+R"). '' = closed, 'live' = the running task, else the run's id. Restored by pages/startup.js.
export const PANEL_KEY = 'activityPanel';
export const panelMemory = (open, run) => (open ? (run == null ? 'live' : String(run)) : '');
export function openActivity(open, {fromHistory = false} = {}) {
  // Actions → Runs on screen holds the run panel: the run shows there, never in a drawer over it (owner, 25 Oct 2026).
  if (open && runsTabShown()) { showRunsTab(shared.selectedRun ?? undefined); return; }
  if (open) { mountInDrawer(); pinDefault(); }   // the generic Details: the running, next queued or latest run, then kept (renderer/run-pick.js)
  if (!fromHistory && open === $('activity-panel').hidden) (open ? panelOpened : panelClosed)(shared.selectedRun);
  if (open) claimOverlay('activity'); else releaseOverlay('activity');   // a job's drawer and this panel take turns (renderer/overlay-slot.js)
  show($('activity-panel'), open);
  remembered(PANEL_KEY, panelMemory(open, shared.selectedRun));
  if (open) refreshGmailConnection();   // Gmail's connection as it is now, for the header button and the schedule
  // No dimming: the panel is part of the bottom bar; a press anywhere else on the page closes it (below).
  $('activity').classList.toggle('open', open);
  $('activity-toggle').setAttribute('aria-expanded', open);
  if (open) $('log').scrollTop = $('log').scrollHeight;
  barLabel();
  if (lastActivity) renderActivity(lastActivity);  // the bar drops "Next jobs check" while the panel shows it
}

/**
 * A press that starts a task of `kind`: the panel shows that task from this moment (renderer/run-pick.js), whatever it showed before; `open` also opens the drawer.
 * -> undo(), for a start that was refused: the panel goes back to what it showed, and a drawer this press opened closes. It does nothing once another run was picked.
 */
export function followStart(kind, {open = false} = {}) {
  const before = shared.selectedRun, opened = open && $('activity-panel').hidden && !runsTabShown();
  const token = shared.selectedRun = startingRun(kind);
  if (open) openActivity(true);
  if (lastActivity) renderActivity(lastActivity);
  return () => {
    if (shared.selectedRun !== token) return;
    shared.selectedRun = before;
    if (opened) openActivity(false);
    else if (lastActivity) renderActivity(lastActivity);
  };
}

registerOverlay('activity', {close: () => openActivity(false), open: () => openActivity(true)});

// In-app notifications: a scheduled job starting (this poll), and a finished run the app hands over (announceEnded); click one to see it.
const whereOf = run => run.source === 'github' ? t('pagesAuditPunct.a10') : '';
let announced;  // the id of the run announced as started (undefined until the first poll: what runs then is not news)
/** Say that a scheduled job started, once per run. Takes the poll's activity; a finished run is never said here (announceEnded). */
export function announceRuns({running}) {
  if (announced === undefined) { announced = running?.id ?? null; return; }
  if (!running || running.id === announced) return;
  announced = running.id;
  const kind = KIND[kindOf(running)] || KIND.search;
  if (running.trigger === 'schedule' && !running.quiet) toastMessage({title: t('pagesShortActivity.m27', {"icon": kind.icon, "name": kind.name}), body: t('pagesShortActivity.m28', {"where": whereOf(running)}), target: {activity: true}, tone: 'info'});
}
const raised = run => ({notice: true, kind: kindOf(run), slot: slotOf(run)});
/** The stop toast's Try again, as the run card's Run again (pages/activity-problem-box.js rerunKind, which closes an import cycle from here): the task's own Run button,
 * and a browser run ticks only the sites it had not read (visits-card.js rerunSites, a module with no imports; Claude review on #4798). */
function tryAgain(run) {
  if (kindOf(run) === 'visits') shared.visitsPreselect = rerunSites(run.log || []);
  runButton(kindOf(run))?.click();
}
// The lasting "AI paused" line of Jobs and Focus follows the run that just ended, before the next read of the settings (lib/ai-paused.js keeps the same verdict).
function paintPaused(run) {
  const stop = aiStop(run), settings = shared.state?.settings;
  if (!settings || (!stop && !(run.ai?.answered > 0 && !run.ai.stopped))) return;
  settings.aiPaused = stop;
  document.dispatchEvent(new Event('ai-paused'));
}
// An Apply batch: the Apply dialog and its toast said how it ended (pages/apply-result.js). A scheduled run that waits: the window asks for the browser itself, once a day (pages/schedule-needs-browser.js), and Focus keeps its row.
const saidElsewhere = run => !!(run.batch || run.tally?.waits);
// A check that read nothing records its reason in English (lib/run-result.js): another language says where the reason is.
const unreadKey = run => (silentWho(run) ? 'noAnswerBody' : notChecked(run) && !run.off && getLocale() !== 'en' ? 'gmailWhy' : '');
/** Show one finished run's pop-up. Invariant: called only for a run lib/app-notify.js announceRuns hands over, so a run is never announced twice. */
export function announceEnded(run) {
  paintPaused(run);
  if (saidElsewhere(run)) return;
  if (run.tally) { toastMessage({...scheduledWords(run.tally, getLocale()), target: scheduledTarget(run.tally), tone: runTone(run), ...raised(run)}); return; }   // a scheduled Apply run: the same words as its system notice
  const kind = KIND[kindOf(run)] || KIND.search;
  const unread = unreadKey(run);
  const said = unread ? completionText(getLocale(), unread) : `${capital(outcome(run))}${whereOf(run)}`;   // the title already says who did not answer
  const stop = aiStop(run);   // the person's own AI stopped: the reason is the title, and the one step is the button (owner, 14 Dec 2026)
  // Whose side it is, and Try again (owner, 16 Dec 2026, via coordinator 27; words approved as rendered): the person's own AI, or an answer we could not use (reported to us).
  if (stop) { const words = stopToast(stop, kind.name, getLocale()); toastMessage({title: words.title, body: `${words.body}${run.new > 0 ? ` ${asSentence(said)}` : ''}${deliveryHead(run) ? ` ${deliveryHead(run).hint}` : ''}`, action: {label: stopToast.label(getLocale()), run: () => tryAgain(run)},
    target: {run: run.id}, tone: words.ours ? 'bad' : 'warn', ...raised(run)}); return; }
  const limit = aiLimitHead({...run, kind: kindOf(run)}, kind.name);   // the AI stopped it: why, and when it goes on, never "results unavailable" (owner, 14 Dec 2026)
  if (limit) { toastMessage({title: limit.title, body: [limit.summary, limit.hint].filter(Boolean).join(' '), target: {run: run.id}, tone: runTone(run), ...raised(run)}); return; }
  if (run.skipped) { toastMessage({title: doneTitle(nameOf(run), run), body: run.skipped, target: {run: run.id}, tone: runTone(run), ...raised(run)}); return; }   // its Get Pro button: toastMessage
  toastMessage({title: doneTitle(nameOf(run), run), body: run.fewJobs ? asSentence(said) + completionText(getLocale(), 'fewMore') : runWarned(run) && !partialSearch(run) ? asSentence(said) + warnedWords(run, getLocale()) : said, target: resultTarget(run), tone: runTone(run), ...raised(run)});   // a click opens this run's result
}

// What a run's toast opens: a Gmail check's one updated job (A197), else the run's own result.
const resultTarget = run => (run.updateJob && run.ok !== false ? {view: 'jobs', job: run.updateJob} : {run: run.id});

// Setup step 2's card: empty (drop-zone wording) or holding the chosen file (name, when added) with Replace as its one button.
export function refreshCv() {
  const {cvName, cvAddedAt} = shared.state.settings, kinds = CV_FILES.label;
  show($('cv-file'), !!cvName);
  $('cv-name').textContent = cvName || t('pagesStatus.noCv');
  $('cv-meta').textContent = cvName && cvAddedAt ? t('pagesShortActivity.m29', {"when": displayDate(new Date(cvAddedAt), {day: 'numeric', month: 'short'})}) : '';
  $('cv-choose').classList.toggle('primary', !cvName);   // chosen: Replace is quiet, Continue is the one primary
  $('cv-choose').classList.toggle('secondary', !!cvName);
  $('cv-choose-label').textContent = cvName ? t('pagesStatus.replaceCv') : t('pagesDynamicActivity.m17', {"kinds": kinds});
  $('cv-kinds').textContent = `· ${kinds}`;
  $('cv-next').disabled = !shared.state.hasCv;
  if (cvName) showCvEmail(undefined, toastMessage); else show($('cv-email'), false);   // the CV's address and the e-mail line (pages/cv-email-consent.js)
}

// The wizard asks nothing but an optional note (strategy step, before building): the AI proposes the goals from the CV, the review corrects them.
export const QUESTIONS = {anything_else: 'q-more'};
export const currentAnswers = () => Object.fromEntries(Object.entries(QUESTIONS).map(([key, id]) => [key, $(id).value.trim()]));

export async function buildDraft() {
  goStep('draft');
  shared.rebuildAsked = false;
  show($('draft-intro'), false); show($('draft-actions'));
  show($('draft-loading')); show($('draft-view'), false); show($('draft-error'), false); show($('draft-stale'), false);
  $('draft-title').textContent = t('pagesCommon.yourStrategy'); show($('draft-subtitle'), false); show($('draft-cost'), false);
  $('draft-save').disabled = true;
  if (!aiReady()) {
    showDraftIntro();
    $('draft-error').textContent = t('pagesMisc.strategyAi');
    show($('draft-error'));
    return;
  }
  const answers = currentAnswers();
  // Progress while Claude writes: the part it's on, how much has arrived, and the time so far.
  const started = Date.now();
  $('draft-part').textContent = t('pagesStatus.readingCv'); $('draft-percent').textContent = ''; $('draft-bar').style.width = '2%';
  const clock = setInterval(() => {
    const seconds = Math.round((Date.now() - started) / 1000);
    $('draft-time').textContent = t('pagesDynamicActivity.m18', {"value1": Math.floor(seconds / 60), "value2": String(seconds % 60).padStart(2, '0')});
  }, 1000);
  try {
    shared.draft = await window.pilot.draftStrategy(answers);
  } catch (error) {
    clearInterval(clock);
    showDraftIntro();  // the note stays, Build tries again
    $('draft-error').textContent = t('pagesDynamicActivity.m19', {"humanError": humanError(error.message.replace(/^Error invoking remote method '[^']+': /, ''))});
    show($('draft-error'));
    return;
  }
  clearInterval(clock);
  renderDraft();
}

