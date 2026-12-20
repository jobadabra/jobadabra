// What the one button of a Needs you row does for each step of an application (renderer/next-step.js): it lands on that step, never on a page where the person has to look for it.
// Invariant: no press here submits an application. Where a step is done on the employer's page in Chrome, its tab comes to the front; every other step opens the drawer on it.
import {shared} from './shared.js';
import {openSession} from './session-log.js';   // cycle by design: used inside functions only
import {openForm, reopenClosedTab} from './session-needs.js';
import {fillAgainSession, restartSession, skipSession} from './session-actions.js';
import {renewLinkedin} from './linkedin-consent.js';

const inDrawer = item => openSession(item.id);
/** The form's own Chrome tab, in front (opened again when it is gone); a form in the app's hidden browser is in the drawer. */
const onPage = (item, button) => (item.background ? inDrawer(item) : openForm(item, button));
const PRESS = {
  Continue: item => fillAgainSession(item), FillAgain: item => fillAgainSession(item),   // one call: the app goes on from what it kept when it kept something (lib/continue-application.js)
  ReopenForm: (item, button) => reopenClosedTab(item, button), StartAgain: item => restartSession(item), PostingClosed: item => skipSession(item),   // the posting is gone: its application ends and the job is dismissed, with no question
  RenewLinkedin: () => renewLinkedin(),
  SignIn: onPage, MakeAccount: onPage, ReadPage: onPage, FrontTab: onPage,
  AnswerNamed(item, _button, {question}) {
    if (item.background) shared.focusAsk = {id: item.id, question};   // the drawer opens on this question (session-live.js focusAsked)
    inDrawer(item);
  },
};
/** Does `step` ([name, values] of nextStep) of the application `item`; `button` is the one pressed. */
export const doStep = (item, [name, values], button) => (PRESS[name] || inDrawer)(item, button, values);
