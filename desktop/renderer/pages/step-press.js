// What the one button of a Needs you row does for each step of an application (renderer/next-step.js): it lands on that step, never on a page where the person has to look for it.
// Invariant: no press here submits an application. Where a step is done on the employer's page in Chrome, its tab comes to the front; every other step opens the drawer on it.
import {shared} from './shared.js';
import {openSession} from './session-log.js';
import {openForm, reopenClosedTab} from './session-needs.js';
import {cancelSession, fillAgainSession, restartSession, skipSession} from './session-actions.js';
import {renewLinkedin} from './linkedin-consent.js';

const inDrawer = item => openSession(item.id);
/** The form's own Chrome tab, in front (opened again when it is gone); a form in the app's hidden browser is in the drawer. */
const onPage = (item, button) => (item.background ? inDrawer(item) : openForm(item, button));
/** The drawer, on this question (session-live.js focusAsked). */
function askOne(item, _button, {question}) {
  if (item.background) shared.focusAsk = {id: item.id, question};
  inDrawer(item);
}
const PRESS = {
  Continue: item => fillAgainSession(item), FillAgain: item => fillAgainSession(item),   // one call: the app goes on from what it kept when it kept something (lib/continue-application.js)
  ReopenForm: (item, button) => reopenClosedTab(item, button), StartAgain: item => restartSession(item), CancelRun: item => cancelSession(item), PostingClosed: item => skipSession(item),   // the posting is gone: its application ends and the job is dismissed, with no question
  RenewLinkedin: () => renewLinkedin(),
  OpenBrowser: item => restartSession(item),   // the drawer's own "Open in my browser"
  EnterCode: onPage,   // the person types the code on the site, never the app
  CheckFiles: onPage,   // the file is seen on the form itself
  SignIn: onPage, MakeAccount: onPage, ReadPage: onPage, OpenPage: onPage, FrontTab: onPage,
  AnswerNamed: askOne,
};
/** Does `step` ([name, values] of nextStep) of the application `item`; `button` is the one pressed. */
export const doStep = (item, [name, values], button) => (PRESS[name] || inDrawer)(item, button, values);
shared.doStep = doStep;   // for the list that draws the rows (session-log.js), which this file imports
