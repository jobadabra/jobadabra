// The notification for a Gmail check that read nothing (not connected, sign-in revoked): "not checked", never "had problems". Guarded by test/unit/main/gmail-not-checked-one-state.test.js.
import {completionText, completionWords} from '../i18n/completion-notices.js';
import {notChecked, silentWho} from '../renderer/run-status.js';

/** Present the existing not-checked verdict; only explicit user locale changes authored framing, never the target or reason. */
export function notCheckedNotice(run, locale) {
  if (!notChecked(run)) return null;
  const text = (key, canonical) => completionWords(locale, key, {}, canonical);
  const where = run.where === 'github' ? text('where', ' (on GitHub)') : '';
  const target = run.id == null ? {} : {target: {run: run.id}}, who = silentWho(run);   // a click opens that run's result, as for every notice
  if (who) return {title: completionText(locale || 'en', 'noAnswer', {who}) + where, body: completionText(locale || 'en', 'noAnswerBody'), ...target};
  return {title: text('gmailNotChecked', 'Gmail check not checked') + where, body: run.off ? text('gmailDisconnected', 'Gmail is not connected. Open to see how to connect it.') : text('gmailWhy', 'Open to see why and what to do.'),
    ...target};
}
