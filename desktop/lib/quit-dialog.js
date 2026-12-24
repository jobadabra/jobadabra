// What "Remove this session" asks when its job is still Applying in Notion: was it submitted?
import {t} from '../i18n/native.js';
import {criticalLabel, taskLabel} from '../i18n/quit-labels.js';
import {startsAgain} from './quit-kinds.js';
import {t as popupWord} from '../i18n/quit-popup.js';
export function submitted(company) {
  return {
    message: t('native.submittedQuestion', {company: company || t('native.thisCompany')}),
    detail: t('native.submittedDetail'),
    buttons: [t('native.submittedYes'), t('native.submittedNo'), t('native.cancel')],
  };
}

// The same question when the app pressed Submit and no confirmation came (owner, 13 Dec 2026): the app sent it, so it never asks whether "you" did.
export const wasSent = company => ({...submitted(company), message: t('native.sentQuestion', {company: company || t('native.thisCompany')}), buttons: [t('native.sentYes'), t('native.sentNo'), t('native.cancel')]});

// "Cancel application": what goes, asked once (the form's answers are lost with its tab).
export function cancel(company) {
  return {
    message: company ? t('native.cancelCompanyQuestion', {company}) : t('native.cancelQuestion'),
    detail: t('native.cancelDetail'),
    buttons: [t('native.cancelApplication'), t('native.keepIt')],
  };
}

// "Cancel all applications" (owner, 5 Nov 2026: in place of the header's Stop): which ones go, asked once.
export function cancelAll(sessions, label = session => session.company || t('native.application')) {
  return {
    message: sessions.length === 1 ? t('native.cancelOne') : t('native.cancelMany', {count: sessions.length}),
    detail: `${sessionLines(sessions, label).join('\n')}\n\n${t('native.cancelAllDetail')}`,
    buttons: [t('native.cancelAll'), t('native.keepThem')],
  };
}

// The words of the "you're quitting while something works" dialogs (native macOS/Windows dialogs: a title, a few
// lines, buttons). Short, one line per thing that would stop, and what happens to it.
const SHOWN = 4;

// "• N26" per session (the company: the job title is long and the list only has to be recognised), then "+ 2 more".
// Two at one company get their job title too ("Canonical · Site Reliability Engineer").
export function sessionLines(sessions, label) {
  const names = sessions.map(label);
  const twice = name => names.filter(other => other === name).length > 1;
  const lines = sessions.slice(0, SHOWN).map((session, i) => `•  ${twice(names[i]) && session.title ? `${names[i]} · ${session.title}` : names[i]}`);
  if (sessions.length > SHOWN) lines.push(t('native.moreSessions', {count: sessions.length - SHOWN}));
  return lines;
}

// Why (2026-10-28, owner: "Always close it"; localization 7 Nov 2026): the hidden browser still closes with the app; translate this explanation without changing that behavior.
const afterOf = sessions => t(sessions.some(session => session.background) ? 'native.afterHidden' : 'native.afterForms');

// Only Claude sessions are working (the queue is empty): keep them, or stop them and quit.
export function sessionsOnly(sessions, label) {
  const one = sessions.length === 1, who = sessions.every(session => session.background) ? t('native.hiddenBrowser') : 'Claude';
  return {
    message: t(one ? 'native.sessionsOne' : 'native.sessionsMany', {who, count: sessions.length}),
    detail: `${sessionLines(sessions, label).join('\n')}\n\n${t(one ? 'native.stoppingOne' : 'native.stoppingMany', {after: afterOf(sessions)})}`,
    buttons: [t('native.keepWorking'), t('native.stopQuit')],
  };
}

// Searches, queued jobs and/or sessions: quit when they finish, quit now, or stay.
export function working({busy = null, queue = [], sessions = [], important = [], taskName, label}) {
  const lines = important.map(what => t(startsAgain(what) ? 'native.downloadQuit' : 'native.importantQuit', {what: criticalLabel(what)}));
  if (busy) lines.push(t('native.busyQuit', {task: taskLabel(busy.kind, taskName)}));
  if (queue.length) lines.push(t(queue.length === 1 ? 'native.queueOne' : 'native.queueMany', {count: queue.length, tasks: queue.map(job => taskLabel(job.kind, taskName)).join(', ')}));
  if (sessions.length) lines.push(t(sessions.length === 1 ? 'native.claudeOne' : 'native.claudeMany', {count: sessions.length, names: sessions.slice(0, SHOWN).map(label).join(', ') + (sessions.length > SHOWN ? '…' : '')}));
  if (important.length && !busy && !queue.length && !sessions.length) {   // only an export, a Notion setup…: no jobs to run again
    return {message: t('native.stillWorking'), detail: `${lines.join('\n')}\n\n${t('native.finishImportant')}`,
      buttons: [t('native.quitDone'), t('native.quitNow'), t('native.cancel')]};
  }
  return {
    message: t('native.stillWorking'),
    detail: `${lines.join('\n')}\n\n${t('native.finishWork')}` +
      (sessions.length ? `\n\n${afterOf(sessions)}` : ''),
    buttons: [t('native.quitDone'), t('native.quitNow'), t('native.cancel')],
  };
}

const onPageText = (held, label) => `${popupWord('quitPopup.onPage', {count: held.length})}\n${popupWord('quitPopup.onPageNote', {names: held.slice(0, SHOWN).map(label).join(', ') + (held.length > SHOWN ? '…' : '')})}`;
/** `dialog` with the sent applications whose open page the quit closes (`held`, lib/quit-on-page.js) added to what it says; the same dialog when there are none. */
export const withOnPage = (dialog, held, label) => (held.length ? {...dialog, detail: `${dialog.detail}\n\n${onPageText(held, label)}`} : dialog);
/** Only such applications: open them (first), or quit anyway (owner, 24 Dec 2026: "Yes, with the 2 texts"). */
export const onPageOnly = (held, label) => ({message: popupWord(`quitPopup.${held.length === 1 ? 'finishOne' : 'finishMany'}`), detail: onPageText(held, label), buttons: [popupWord(`quitPopup.${held.length === 1 ? 'openOne' : 'openMany'}`), popupWord('quitPopup.quitAnyway')]});
