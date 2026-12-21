// What the one button of a Needs you row does for each step of an application (renderer/next-step.js): it lands on that step, never on a page where the person has to look for it.
// Invariant: recovery and verification open the existing session only; no fill, external tab or submission starts here.
import {shared} from './shared.js';
import {openSession} from './session-log.js';
import {skipSession} from './session-actions.js';
import {renewLinkedin} from './linkedin-consent.js';

const inDrawer = item => openSession(item.id);
/** Open the existing session; its live view checks page availability without creating a tab. */
const onPage = async item => {
  await inDrawer(item);
  if (shared.openSessionId === item.id && item.background) shared.revealHeldPreview?.(item.id, true);
};
/** The drawer, on this question (session-live.js focusAsked). */
function askOne(item, _button, {question}) {
  if (item.background) shared.focusAsk = {id: item.id, question};
  inDrawer(item);
}
const PRESS = {
  Continue: inDrawer, FillAgain: inDrawer,   // Recovery is reviewed in the existing session before any intentional new start.
  ReopenForm: inDrawer, StartAgain: inDrawer, PostingClosed: item => skipSession(item),   // the posting is gone: its application ends and the job is dismissed, with no question
  RenewLinkedin: () => renewLinkedin(),
  OpenBrowser: inDrawer,
  SolveCheck: onPage,
  EnterCode: onPage,   // the person types the code on the site, never the app
  CheckFiles: onPage,   // the file is seen on the form itself
  SignIn: onPage, MakeAccount: onPage, ReadPage: onPage, OpenPage: onPage, FrontTab: onPage,
  AnswerNamed: askOne,
};
/** Does `step` ([name, values] of nextStep) of the application `item`; `button` is the one pressed. */
export const doStep = (item, [name, values], button) => (PRESS[name] || inDrawer)(item, button, values);
shared.doStep = doStep;   // for the list that draws the rows (session-log.js), which this file imports
