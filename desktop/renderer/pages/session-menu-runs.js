// What each entry of an application's ⋯ runs (pages/session-menu.js), in the drawer and on its row. Only app.js imports this, so the menu itself stays free of import cycles.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {sessionPlace} from '../targets.js';
import {drawerOpen} from './applying-page.js';
import {renewLinkedin} from './linkedin-consent.js';
import {cancelSession, dismissJob, isDismissing, markSubmitted, pauseSession, restartSession, resumeSession, skipSession} from './session-actions.js';
import {cvMenu} from './session-form-card.js';
import {openPage, showHeld, showInWindow} from './session-live.js';
import {openSession, renderSessionPage} from './session-log.js';
import {init as sessionMenu} from './session-menu.js';
import {reviewStates} from './session-needs.js';
import {panelIsDead, reloadTab} from './session-next-step.js';
import {terminalShown, toggleTechnicalLog} from './session-steps.js';
import {shared} from './shared.js';
import {toastMessage} from './startup.js';

const problem = item => (title, text) => toastMessage(title, text || t('pagesCommon.tryAgain'), sessionPlace(item), 'bad');
/** The CV entries of an application or a checked job: Check match and Tailor my CV, or Add job to my list. */
const cv = item => cvMenu(item, {done: renderSessionPage, problem: problem(item)});
const inDrawer = item => drawerOpen() && shared.openSessionId === item.id;
const logShown = item => inDrawer(item) && terminalShown(item);
/** Technical log: its place is the drawer, so from a row the drawer opens on it. */
async function log(item) {
  const here = inDrawer(item);
  if (here || !terminalShown(item)) toggleTechnicalLog(item);
  if (here) renderSessionPage(); else await openSession(item.id);
}
/** Show it: the held page, large; from a row its drawer opens first. */
async function showIt(item) {
  if (!inDrawer(item)) await openSession(item.id);
  showHeld(item.id);
}
/** Show in a window: the held page in its own window; from a row its drawer opens first, so the page has a place to come back to. */
async function showWindow(item) {
  if (!inDrawer(item)) await openSession(item.id);
  await showInWindow(item.id);
}
/** What a checked job's row runs; the job has no application yet. */
export const jobRuns = {view: job => window.pilot.openExternal(job.url), cv, dismiss: dismissJob, dismissing: isDismissing};
/** Hands the ⋯ of every application its actions; app.js calls it once at the start. */
export function init() {
  sessionMenu({viewJob: item => window.pilot.openExternal(item.url), cv, showIt, log, logShown, renewLinkedin, showWindow,
    openBrowser: restartSession, startAgain: restartSession, submitted: item => markSubmitted(item), reload: reloadTab, pause: pauseSession, resume: resumeSession, stopClaude: item => window.pilot.sessionStop(item.id),
    cancel: cancelSession, dismiss: skipSession, form: id => reviewStates.get(id), page: openPage, panelDead: panelIsDead});
}
