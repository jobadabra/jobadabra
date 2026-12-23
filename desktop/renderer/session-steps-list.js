// The steps of a session in plain words ("What happened", pages/session-steps.js draws them). No imports and no window: test/unit/renderer/session-steps.test.js feeds it sessions and
// form reports. `submitted` and `time` come from the page (session-state.js isSubmitted, activity.js clockTime).
// The reasons where the page says what to do, or the site is broken: nothing for Claude to finish (desktop/lib/application-journey.js INFORM; test/unit/renderer/session-steps.test.js keeps them equal).
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {serverSteps} from './server-form.js';
import {buttonOf} from './next-step.js';
export const INFORM_STUCK = ['email', 'told', 'other', 'site_broken'];

// A hidden-browser session's own live log (lib/session-journal.js, sent with the session list), each step with its time. Its latest step is
// "now" while the application still runs (not handed to you, not sent). Why (5 Nov 2026, owner: "We should have live update log … so that the user
// gets a good sense even without live preview"): the derived steps said "Opened the job in Chrome" for a form no Chrome tab ever had.
const journalSteps = (item, submitted, time) => {
  const steps = item.journal.map(step => ({tone: step.tone === 'warn' ? 'warn' : 'done', text: `${step.text} · ${time(step.at)}`}));
  const last = steps.at(-1);
  if (!submitted && !item.outcome && last.tone === 'done') last.tone = 'now';
  return steps;
};

// → [{tone: 'done'|'warn'|'now', text}], oldest first. Pure: the test feeds it sessions and form reports.
// `clock` writes a live-log step's time (to the second; default `time`).
export function sessionSteps(item, state = null, {submitted = false, time = at => at, clock = time, go = ''} = {}) {
  return item.background && item.journal?.length ? journalSteps(item, submitted, clock) : derivedSteps(item, state, submitted, time, go);
}

// The words of the reason a session stopped and needs the person; '' when it is not stuck.
function stuckStep(item) {
  if (item.stuck === 'stopped') return item.note || t('helperState.stoppedYou');
  if (item.stuck === 'account') return item.note || t('helperState.siteNeedsAccount');
  if (item.stuck === 'incomplete') return item.note || t('helperState.nothingCouldFill');
  if (item.stuck === 'ai_stopped') return t('helperState.aiCannotAnswer');   // the AI line on Jobs and Focus names which AI and why (lib/ai-paused.js)
  if (INFORM_STUCK.includes(item.stuck)) return item.note || (item.stuck === 'site_broken' ? t('helperState.siteNoAnswer') : t('helperState.pageSays'));   // the address is in the note: nothing is sent for you
  if (item.stuck === 'no-form') return /^Needs you:/.test(item.note || '') ? item.note : t('helperState.noFormYet');   // a bot check in front of the form says so
  return '';
}

// What the session lived through before now (`earlier`, lib/application-journey.js): a Stop that Reopen form or a new Fill cleared, and each reopen (#3408).
const EARLIER = {stopped: () => t('helperState.stoppedYou'), 'stopped-other': () => t('helperState.stoppedOther'),
  reopened: (step, time) => t('helperState.reopenedChrome', {when: step.at ? ` · ${time(step.at)}` : ''})};

// A session in Jobadabra's browser was never in Chrome (A78): its steps say so and name the card's own next button (`go`); a Chrome session's words are unchanged.
const openedWords = (item, time) => t(item.background ? 'helperState.openedHeld' : 'helperState.openedChrome', {when: item.startedAt ? ` · ${time(item.startedAt)}` : ''});
function yourTurnWords(item, left, go) {
  const own = !!item.background && !!go;
  if (left) return own ? t('helperState.yourTurnFieldsGo', {count: left, button: go}) : t('helperState.yourTurnFields', {count: left});
  return own ? t('helperState.yourTurnSubmitGo', {button: go}) : t('helperState.yourTurnSubmit');
}
/** The name of the drawer's own next button for a session in Jobadabra's browser (A78), from what its card said (`held`: {id, live}): Send while its page is held, else Continue, a closed application's one button. */
export const goName = (item, held) => (!item.background ? '' : buttonOf([held?.id === item.id && held.live ? 'ReviewSend' : 'Continue']));
/** -> the panel's one count from its report ({total, left}: required questions, uploads included, plus the AI's answers Ready waits on), or null from an older panel. */
export const oneCount = state => (Number(state?.count?.total) > 0 ? {total: Number(state.count.total), left: Math.max(0, Number(state.count.left) || 0)} : null);
// The steps the window derives from the session and its form report: a Chrome session, or a hidden one whose log is gone (the app restarted).
// `go`: the name of the drawer's own next button for a session in Jobadabra's browser (Send when its page is held, Continue or Fill it again when it is closed), from the card (pages/session-steps.js).
function derivedSteps(item, state, submitted, time, go) {
  const there = serverSteps(item, time);   // no Chrome tab ever opened for an application our servers worked on
  const steps = there.length ? there : [{tone: 'done', text: openedWords(item, time)}];
  for (const step of item.earlier || []) if (EARLIER[step.what]) steps.push({tone: 'done', text: EARLIER[step.what](step, time)});
  const stuck = stuckStep(item);
  if (stuck) steps.push({tone: 'warn', text: stuck});
  const total = Number(state?.total) || 0, one = oneCount(state) || {total, left: Math.max(0, Number(state?.left) || 0)};
  if (total && !state.account) {
    // A98 (owner, 22 Dec 2026, "Required + CV upload (Recommended)"): the panel's one count when its report carries it, so the steps, the drawer and the panel say one N of M.
    // A234 (23 Dec 2026, seen live: 12, 9 of 11, 10 and 2 in one drawer): every line here says that one count.
    steps.push({tone: 'done', text: t('helperState.readFormFields', {count: one.total})});
    steps.push({tone: 'done', text: t('helperState.filledOf', {done: one.total - one.left, total: one.total})});
    const suggested = (state.proposals || []).filter(proposal => proposal?.value).length;
    if (suggested) steps.push({tone: 'done', text: t('helperState.answersSuggested', {count: suggested})});
  }
  if (submitted) steps.push({tone: 'done', text: t('helperState.submittedMarked')});
  else if (item.status === 'running' && (item.note || t('helperState.workingEllipsis')) !== steps.at(-1).text) steps.push({tone: 'now', text: item.note || t('helperState.workingEllipsis')});   // never the line just said (an email posting's note is its warning)
  else if (total && !state.account) steps.push({tone: 'now', text: yourTurnWords(item, one.left, go)});
  return steps;
}

