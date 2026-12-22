// What a person can do with one application: the one list both the drawer's icon row (icon-actions.js) and the row's ⋯ on Applying draw, so the same state offers the same things in the same place.
// Why (owner, 21 Dec 2026: "let's add this action menu in the main list."; "B: only this job's actions (Recommended)"; of the drawer's footer: "the buttons placements and the action menu is very
// chaotic"): three groups in one order, whatever the state: this job, this application, ending it. An entry that does not fit is left out; the others keep their place. What acts on every
// application (Stop the extension, Cancel all applications) is in the one ⋯ at the top of the list (listMenu).
// Invariants: every entry has an icon (owner, 21 Dec 2026: "is missing icon"); nothing here submits. app.js hands the actions in: importing the pages here would close import cycles.
// Guard: test/unit/renderer/session-menu.test.js, integration/app/screen-row-menu.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {askedItems, readyDrafts} from '../asked-items.js';
import {resumeOffered} from '../claude-help.js';
import {liveButtons, sessionCard} from '../live-card.js';
import {pressedUnsure} from '../ready-groups.js';
import {cancellable, isLive, isSubmitted} from '../session-state.js';
import {$} from './core.js';
import {pageClosed} from './held-pages.js';
import {shared} from './shared.js';

let on = {};
/** Hands in what each entry runs: {viewJob, cv(item), showIt, showWindow, openBrowser, submitted, reload, renewLinkedin, startAgain, pause, resume, stopClaude, log, cancel, dismiss} (each takes the application),
 * and what the list cannot know: form(id) its fields' report, page(id) {facts, closed} of the page open in the drawer or null, panelDead(id), logShown(item). */
export function init(given) { on = given; }

/** Dismiss job, named and drawn as Jobs does it (owner, 21 Dec 2026: "Dismiss job (Recommended)"). */
const dismissEntry = run => ({icon: 'close', label: t('pagesSessionStates.dismissJob'), title: t('pagesJobsHelp.notInterested'), tip: t('pagesSessionStates.dismissTip'), danger: true, run});
const viewEntry = run => ({icon: 'external', label: t('pagesSessionStates.viewJob').replace(/\s*↗$/, ''), run});
const postingGone = item => ['posting_gone', 'run_unreadable'].includes(item.background?.reason);   // words-ok: our own hand-off reason ids. The one way on is the row's own button: Remove, Cancel it
// A179: a confirmed one is over before its outcome is written.
const over = item => !!item.cancelling || isSubmitted(item) || item.background?.state === 'receipt_confirmed' || pressedUnsure(item.background) || postingGone(item);

/** The entries of an application in the hidden browser, by its card (live-card.js liveButtons). */
function heldEntries(item) {
  const form = on.form(item.id) || item.background, drafts = readyDrafts(item.background, form), page = on.page(item.id);
  const card = sessionCard(item, {facts: page?.facts, asks: askedItems(form).filter(one => !drafts.includes(one.label)).length, closed: page ? page.closed : pageClosed(item), linkOff: shared.formsOpen?.linkOff, check: form?.check === true});
  const {menu} = liveButtons(card, {window: true});
  const entry = {showIt: () => ({icon: 'maximize', label: t('helperFlow.showIt'), run: () => on.showIt(item)}),
    // The same page in its own window (owner, 21 Dec 2026: "opening in a new/separate window. But preserving the state").
    showWindow: () => ({icon: 'copy', label: t('helperFlow.showWindow'), run: () => on.showWindow(item)}),
    openBrowser: () => ({icon: 'globe', label: t(card.asks ? 'pagesPipeline.openBrowserAgain' : 'pagesSession.openBrowser'), run: () => on.openBrowser(item)}),
    renewLinkedin: () => ({icon: 'link', label: t('pagesLinkedinServices.renewLabel'), run: () => on.renewLinkedin(item)})};
  return ['showIt', 'showWindow', 'openBrowser', 'renewLinkedin'].filter(name => menu.includes(name)).map(name => entry[name]());
}
/** The entries of an application open in the person's Chrome, or with Claude. */
function chromeEntries(item) {
  const claude = item.kind !== 'form', live = isLive(item), entries = [];
  if (on.panelDead(item.id)) entries.push({icon: 'refresh', label: t('pagesSession.reloadTab'), run: () => on.reload(item)});   // offered only after its page failed to answer: a reload loses what was typed since the last save
  if (claude && live && item.status === 'input') entries.push({icon: 'check', label: t('pagesSession.iSubmitted'), run: () => on.submitted(item)});   // its two buttons are Answer and Open in Chrome
  if (claude) entries.push({icon: 'refresh', label: t('pagesSessionStates.startAgain'), run: () => on.startAgain(item)});
  if (claude && live) entries.push({icon: 'clock', label: t('pagesSessionStates.pauseClaude'), run: () => on.pause(item)});
  if (item.resumable && resumeOffered()) entries.push({icon: 'chat', label: t('pagesSessionStates.resumeClaude'), run: () => on.resume(item)});
  if (claude && live) entries.push({icon: 'bot', label: t('pagesSessionStates.stopClaude'), run: () => on.stopClaude(item)});
  return entries;
}
/** Groups of entries with a line between them; an empty group leaves no line. */
const grouped = groups => groups.filter(group => group.length).flatMap((group, at) => (at ? ['-', ...group] : group));

/** The ⋯ of one application, for the drawer and for its row. */
export function applicationMenu(item) {
  const done = over(item), ends = cancellable([item]).length && !done;
  const job = [...(item.url ? [viewEntry(() => on.viewJob(item))] : []), ...(done ? [] : on.cv(item))];
  const application = [...(done ? [] : item.background ? heldEntries(item) : chromeEntries(item)),
    {icon: 'terminal', label: t(on.logShown(item) ? 'pagesCommon.hideLog' : 'pagesCommon.technicalLog'), run: () => on.log(item)}];
  const ending = ends ? [{icon: 'undo', label: t('pagesSessionStates.cancelApplication'), tip: t('pagesSessionStates.cancelTip'), danger: true, run: () => on.cancel(item)}, dismissEntry(() => on.dismiss(item))] : [];
  return grouped([job, application, ending]);
}
/** The ⋯ of a checked job that has no application yet (Needs you): the same order; `run`: {view, cv: entries, dismiss}. */
export const jobMenu = run => grouped([[viewEntry(run.view), ...run.cv], [dismissEntry(run.dismiss)]]);

/** The ⋯ at the top of the list: what acts on every application. Cancel all only while one is unfinished (session-log.js paintCancelAll says so on its hidden button). */
export function listMenu() {
  const all = $('ss-cancel-all');
  return grouped([[{icon: 'puzzle', label: t('pagesSessionStates.stopExtension'), run: () => $('ss-stop').click()}],
    all.dataset.offered ? [{icon: 'layers', label: all.textContent, danger: true, disabled: all.disabled, run: () => all.click()}] : []]);
}
