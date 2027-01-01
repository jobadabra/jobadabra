// The top of a run's one result card in its run panel: how it ended (a failure, a stop, warnings, or a clean end for the kinds in run-result-card.js CLEAN_TOP),
// the one number, why, and its fix or next step.
// Moved out of pages/activity-render.js as a pure move (25 Oct 2026). Guarded by the tests that read the activity-*.js sources (desktop/test/activity-source.js),
// desktop/test/unit/renderer/run-status.test.js and the e2e activity suites.
import {number as displayNumber} from '../../i18n/format.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {groupWarnings, limitedJobs, newDetails} from '../run-warnings.js';
import {aiLimitHead, failureHead, runPill, doneTitle, noResultHead, stoppedHead, deliveryHead, notConnectedHead, waitedHead} from '../run-status.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {rerunSites} from '../visits-card.js';
import {$, show} from './core.js';
import {KIND, kindOf, nameOf, warningSummary, WARN_NOUN, plural, signedInSince, gmailConnected, runButton} from './activity-basics.js';
import {showPartial} from './activity-partial.js';
import {cleanTop, liveTop, NUMBER, titleWithNumber, topTone, TOP_TONES} from '../run-result-card.js';

// The box's detail lines, none said twice. said: the box's words are the whole story (our Built-in AI's line, a busy AI asked again), so the raw line stays in the technical log.
function detailLines(head, warnings, summary) {
  if (head?.said) return [];
  return newDetails(groupWarnings(head?.delivery ? warnings.filter(line => !head.lines.includes(line)) : warnings), head?.delivery ? head.hint : summary);
}
// Only a skipped run's button is Get Pro (renderer/run-result-card.js); every other use of the button clears the flag.
const proFlag = next => (next?.pro ? '1' : '');
// `warnings`: the run's warning lines not said elsewhere; `partial`: the sources that did not answer (pages/activity-partial.js);
// `added`: the jobs the run added (its one number); `title`: its result in one line (pages/activity-result-bottom.js); `asks`: the questions it left you;
// `go`: an Apply run's next step ({go, label, line}); `links`: the run logged a job (its links are drawn); `hasLog`: it has log lines; `summary`: a line under the title; `step` / `count`: a running run's
// step in words and its count (the sites a browser run read), for its running top. Returns {next, clean, shown, hint}: whether the top offers the run's next step (the footer then does not repeat it), says the result, is drawn at all, and the box's own way out (the footer's line).
// clean-code-ok: Why (23 Dec 2026): an old function that this change makes shorter (a parameter and its branches are gone); splitting it is not this redesign.
export function drawResultTop({run, warnings, partial, added = 0, title = '', asks = 0, links = false, hasLog = true, summary = '', step = '', count = null, go = null}) {
  // Warnings (Notion busy, a step skipped…) shown plainly above the log, not buried in it. A run whose row says
  // Warnings — its own verdict — still says so when neither its log nor its report has a line about it: the list's
  // pill and this card never contradict each other.
  // A failed run says so in its box, with its reason and the fix the app can open (#290); one the AI provider stopped
  // says that in plain words, with the way to raise the limit (the owner's mockup, 6 Oct 2026).
  const head = (run && (aiLimitHead({...run, kind: kindOf(run)}, KIND[kindOf(run)]?.name) || stoppedHead({...run, kind: kindOf(run)})
    || deliveryHead({...run, kind: kindOf(run)}) || notConnectedHead(run, gmailConnected()) || waitedHead({...run, kind: kindOf(run)})))
    || signedInSince(failureHead(run && {...run, kind: kindOf(run)}, KIND[kindOf(run)]?.name));
  const warnedOnly = !warnings.length && !partial && !run?.live && !!run?.warned && !head;
  showPartial(partial?.partial);
  const limited = limitedJobs(warnings);
  const problem = warnings.length > 0 || warnedOnly || !!head?.problem;
  const clean = !problem ? cleanTop(run, {kind: kindOf(run), added, asks, title}) : null;
  // A running run, every kind the same way: a spinner, the step it is on, its bar (counted, or sliding before a count); Stop is the header's, the log streams below.
  const live = run?.live && !problem ? liveTop(run, {words: step, count, started: hasLog}) : null;
  const going = run?.live ? liveTop(run, {words: step, count, started: hasLog}) : null;   // the bar shows on a running run's warnings too
  // The top's tone is the pill's (run-result-card.js topTone): a warning amber, a failure red, a clean end green, a clean running run the Running pill's;
  // a live run with warnings stays amber.
  const tone = live ? topTone(run, kindOf(run)) : run?.live ? 'warn' : clean?.tone || (head?.problem || warnings.length || warnedOnly ? topTone(run, kindOf(run)) : 'warn');
  for (const each of TOP_TONES) $('activity-warnings').classList.toggle(`tone-${each}`, each === (tone === 'good' && !clean ? 'warn' : tone));
  show($('activity-warnings-again'), false);
  show($('activity-warnings'), problem || !!clean || !!live);
  Object.assign($('activity-warnings-fix').dataset, {go: '', pro: '', read: '', apply: ''});
  show($('activity-warnings-progress'), !!going);
  if (going) {
    $('activity-warnings-count').textContent = going.count ? t('pagesShortActivity.m47', {"displayNumber": displayNumber(going.count.done), "displayNumber2": displayNumber(going.count.total), "percent": going.count.percent}) : '';
    const bar = $('activity-warnings-progress').querySelector('.bar');
    bar.classList.toggle('is-sliding', !going.count);
    bar.firstElementChild.style.width = going.count ? `${going.count.percent}%` : '';
  }
  // A logged job's own links (Open in Notion, Show in Jobs; pages/activity-run-card.js showRunJob) sit with the top's actions, however it ended.
  show($('activity-warnings-links'), !!links);
  if (live) {
    $('activity-warnings-title').textContent = live.title;
    $('activity-warnings-summary').textContent = summary;   // a run this app does not run that went silent says since when (activity-render.js cardLine)
    for (const id of ['activity-warnings-external', 'activity-warnings-limit', 'activity-warnings-more', 'activity-warnings-list', 'activity-warnings-fix']) show($(id), false);
    return {next: false, clean: false, live: true, shown: true, hint: ''};
  }
  if (clean) {
    // No line of its own: the pill says "Completed" already, so the title names what finished.
    $('activity-warnings-title').textContent = clean.title === runPill({...run, kind: kindOf(run)}, {long: true})[0] ? doneTitle(nameOf(run), run) : clean.title;
    $('activity-warnings-summary').textContent = summary;   // one line the result needs (a Gmail check that changed nothing says so)
    for (const id of ['activity-warnings-external', 'activity-warnings-limit', 'activity-warnings-more', 'activity-warnings-list']) show($(id), false);
    // Its next step opens the run's new jobs, newest first, as the header's link did (pages/activity.js #activity-go).
    show($('activity-warnings-fix'), !!clean.next);
    $('activity-warnings-fix').textContent = clean.next?.label || '';
    Object.assign($('activity-warnings-fix').dataset, {view: clean.next?.view || '', rerun: '', sites: '', score: '', go: clean.next ? '1' : '', pro: proFlag(clean.next)});
    if (go) {   // an Apply run's own next step (renderer/apply-run-model.js)
      show($('activity-warnings-fix'), true);
      $('activity-warnings-fix').textContent = go.label;
      $('activity-warnings-fix').dataset.apply = go.go;
    }
    return {next: !!clean.next || !!go, clean: true, shown: true, hint: go?.line || ''};
  }
  if (problem) {
    // The headline says what it means for you ("9 jobs still need scoring"), not which card this is.
    $('activity-warnings-title').textContent = limited ? t('pagesShortActivity.m48', {"plural": plural(limited, 'job'), count: limited})
      : head?.delivery ? NUMBER[kindOf(run)]?.(added) || title || head.title   // the result first; that its message did not arrive is the line under it
      : head ? (run?.live ? head.title : titleWithNumber(head.title, kindOf(run), added)) : run?.live ? t('pagesStatus.runningWarnings') : t('pagesDynamicActivity.m32', {"value1": WARN_NOUN[kindOf(run)] || t('pagesCommon.run')});
    const summary = head?.delivery ? [head.title, head.summary].filter(Boolean).join('. ') : head?.problem ? head.summary : warnings.length ? warningSummary(warnings, run) : t('pagesAuditFirst.a21');
    $('activity-warnings-summary').textContent = summary;
    const external = $('activity-warnings-external');
    show(external, !!head?.fix?.url);
    external.dataset.url = head?.fix?.url || '';
    external.replaceChildren(...(head?.fix?.url ? [`${head.fix.label} `, icon('external')] : []));
    show($('activity-warnings-fix'), !!head?.fix && !head.fix.url);
    $('activity-warnings-fix').textContent = head?.fix ? head.fix.label : '';
    $('activity-warnings-fix').dataset.view = head?.fix?.view || '';
    $('activity-warnings-fix').dataset.score = head?.fix?.score || '';   // scores the jobs that wait, with the AI this says (pages/activity.js)
    // Run again: the task's own Run button on the Actions page, so it queues, joins and reports like any other run.
    const again = head?.fix?.rerun ? runButton(kindOf(run)) : null;
    $('activity-warnings-fix').dataset.rerun = again ? kindOf(run) : '';
    $('activity-warnings-fix').dataset.sites = again && kindOf(run) === 'visits' ? JSON.stringify(rerunSites(run.log || [])) : '';
    if (head?.fix?.rerun && !again) show($('activity-warnings-fix'), false);
    // Run again beside a fix that is not itself Run again (owner, 25 Oct 2026: "If an action failed we should have run again"), as the Actions banner has it.
    const alsoAgain = !run?.live && !!head?.problem && !head?.fix?.rerun && !head?.noRerun && !!runButton(kindOf(run));
    show($('activity-warnings-again'), alsoAgain || !!head?.again);
    $('activity-warnings-again').textContent = head?.again?.label || t('screenStaticDialogsOne.text656');
    $('activity-warnings-again').dataset.score = head?.again?.score || '';
    $('activity-warnings-again').dataset.rerun = alsoAgain ? kindOf(run) : '';
    show($('activity-warnings-limit'), limited > 0);
    const grouped = detailLines(head, warnings, summary);
    // One line needs no toggle: it is shown. Two or more fold behind "View N details".
    const single = grouped.length === 1;
    const listShown = single || (grouped.length > 0 && !$('activity-warnings-list').hidden && $('activity-warnings-list').dataset.for === String(run?.id));
    $('activity-warnings-list').dataset.for = String(run?.id);
    show($('activity-warnings-list'), listShown);
    show($('activity-warnings-more'), grouped.length > 1);
    $('activity-warnings-more').textContent = listShown ? t('pagesCommon.hideDetails') : t('pagesShortActivity.m49', {"length": grouped.length, count: grouped.length});
    $('activity-warnings-list').replaceChildren(...grouped.map(text => el('li', '', text)));
  }
  return {next: false, clean: false, shown: problem, hint: problem ? head?.hint || '' : ''};
}
/** The title of a run with no ended top: what a queued one waits for, or that a finished one saved nothing (with Read again); no run at all shows none. */
export function drawPlainTop(run, {waiting = '', name = t('pagesExtraCommon.run')} = {}) {
  const head = run && !run.waiting && !run.live ? noResultHead({...run, kind: kindOf(run)}, {name}) : null;
  show($('activity-warnings'), !!(waiting || head));
  $('activity-warnings-title').textContent = waiting || head?.title || '';
  $('activity-warnings-summary').textContent = head?.summary || '';
  for (const id of ['activity-warnings-progress', 'activity-warnings-list', 'activity-warnings-more', 'activity-warnings-external', 'activity-warnings-limit', 'activity-warnings-again']) show($(id), false);
  show($('activity-warnings-fix'), !!head?.fix?.retry && !!run.pageId);   // only a run with a page can be read again
  $('activity-warnings-fix').textContent = head?.fix?.label || '';
  Object.assign($('activity-warnings-fix').dataset, {view: '', rerun: '', sites: '', score: '', go: '', pro: '', apply: ''});
}
