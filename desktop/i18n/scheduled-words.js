// The words of a scheduled run's one report (lib/scheduled-report.js), the same in the notice, the window's pop-up, Recent activity, the e-mail and Telegram.
import {asSentence, completionText} from './completion-notices.js';

/** {unsure, ready, sent, auto, needs} -> {title, body}. The first part that is not 0 is the title, the others follow in the body; a part with 0 is left out. Pure. */
export function scheduledWords({unsure = 0, ready = 0, sent = 0, auto = 0, needs = 0}, locale = 'en') {
  const text = (key, count) => completionText(locale, key, {count});
  const parts = [sent && text('runSent', sent), unsure && text('runUnsure', unsure), ready && text('runReady', ready), auto && text(ready ? 'runAutoMore' : 'runAuto', auto),
    needs && text(auto ? 'runNeedsMore' : 'runNeeds', needs)].filter(Boolean);   // after "N jobs", the short form
  return {title: parts[0] || '', body: parts.slice(1).map(asSentence).join(' ')};
}
/** The same report as one line, for its Recent activity row. Pure. */
export const scheduledLine = (tally, locale) => { const {title, body} = scheduledWords(tally, locale); return body ? `${asSentence(title)} ${body}`.replace(/\.$/, '') : title; };
