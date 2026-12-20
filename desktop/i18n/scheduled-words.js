// The words of a scheduled run's one report (lib/scheduled-report.js), the same in the notice, the window's pop-up, Recent activity, the e-mail and Telegram.
import {asSentence, completionText} from './completion-notices.js';

/** {unsure, ready, sent, auto, needs, waiting, unread: [{title, company}]} -> {title, body}. The first part that is not 0 is the title, the others follow in the body; a part with 0 is left out. Pure. */
export function scheduledWords({unsure = 0, ready = 0, sent = 0, auto = 0, needs = 0, waits = 0, untailored = 0, waiting = 0, unread = []}, locale = 'en') {
  const text = (key, count) => completionText(locale, key, {count});
  if (waits) return {title: text('waitsBrowserTitle'), body: text('waitsBrowserBody')};   // the run did not start: Jobadabra's browser is missing (lib/scheduled-apply.js)
  if (untailored) return {title: text('untailoredTitle'), body: text('untailoredBody')};   // the run sent nothing: no CV could be tailored (lib/scheduled-apply.js)
  const parts = [sent && text('runSent', sent), unsure && text('runUnsure', unsure), ready && text('runReady', ready), auto && text(ready ? 'runAutoMore' : 'runAuto', auto),
    needs && text(auto ? 'runNeedsMore' : 'runNeeds', needs), waiting && text('runWaiting', waiting)].filter(Boolean);   // after "N jobs", the short form; waiting: our servers left them out, as only the computer tailors a CV (lib/cloud-runs.js)
  if (!unread.length) return {title: parts[0] || '', body: parts.slice(1).map(asSentence).join(' ')};
  const jobs = unread.map(({title, company}) => (title && company ? completionText(locale, 'runUnreadJob', {title, company}) : title || company)).join(', '), open = text('runUnreadOpen', unread.length);
  if (!parts.length) return {title: text('runUnread', unread.length), body: `${asSentence(jobs)} ${open}`};
  return {title: parts[0], body: [...parts.slice(1), completionText(locale, 'runUnreadNamed', {count: unread.length, jobs}), open].map(asSentence).join(' ')};
}
const onlyUnread = ({unread, unsure, ready, sent, auto, needs, waiting}) => !!unread?.length && !(unsure || ready || sent || auto || needs || waiting);
/** Where a click on the report goes: the row that offers the download while the browser is missing, the jobs when no CV could be tailored or forms that could not be read are all it says, else Applying → Ready to send. Pure. */
export const scheduledTarget = tally => (tally?.waits ? {view: 'settings', section: 'automation'} : tally?.untailored || onlyUnread(tally || {}) ? {view: 'jobs'} : {view: 'sessions', tab: 'ready'});
/** The same report as one line, for its Recent activity row: a run that waits says only why, as the row cuts a longer line. Pure. */
export const scheduledLine = (tally, locale) => { if (tally.waits) return completionText(locale, 'waitsBrowserLine'); if (tally.untailored) return completionText(locale, 'untailoredTitle'); const {title, body} = scheduledWords(tally, locale); return body ? `${asSentence(title)} ${body}`.replace(/\.$/, '') : title; };
