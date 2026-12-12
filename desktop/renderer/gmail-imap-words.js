// The words of Settings → Gmail's failed Test or Disconnect (pages/gmail-imap.js), one per code the engine answers (src/sources/gmail_imap.py check). Pure, so a test reads it without a window.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';

// Each failed Test's code → its words in pagesGmailImap (desktop/i18n/catalogs/pages/gmail-imap.js).
export const WORDS = {missing: 'missing', password: 'wrongPassword', 'all-mail': 'allMail', offline: 'offline', unreachable: 'unreachable'};

/** The words of a Disconnect: the done line, Truto's refusal (src/sources/gmail_truto.py revoke 'refused': ours to fix, waiting does not help),
 * else not done. `words` is the card's catalog (pagesGmailTruto or pagesGmailImap); only the Truto card has a refusal line. */
export function disconnectWords(answer, words, truto) {
  if (answer?.ok) return t(`${words}.disconnected`);
  if (answer?.error) return answer.error;
  return t(`${words}.${truto && answer?.code === 'refused' ? 'disconnectRefused' : 'disconnectFailed'}`);
}

// A failed Test through Truto: the code the engine answers (src/sources/gmail_truto.py test) → its words in pagesGmailTruto.
const TEST_WORDS = {account: 'testGone', 'not-connected': 'testGone', site: 'testUnreached', offline: 'testUnreached'};

/** The words of Settings → Gmail → Test through Truto: how much of the last 7 days' mail was read, or why not. `recent` stops at one page; `more`
 * (the engine saw mail past it) adds the "+". */
export function trutoTestWords(answer) {
  if (answer?.ok && !answer.recent) return t('pagesGmailTruto.testNone', {email: answer.email});
  if (answer?.ok) return t('pagesGmailTruto.testWorks', {email: answer.email, count: `${answer.recent}${answer.more ? '+' : ''}`});
  if (answer?.error) return answer.error;
  return t(`pagesGmailTruto.${TEST_WORDS[answer?.code] || 'testFailed'}`);
}

/** The plain words for a Test or Disconnect that did not work ({code, said} from the app, or {error} from demo mode). Never a success line. */
export function failureWords(answer) {
  if (WORDS[answer?.code]) return t(`pagesGmailImap.${WORDS[answer.code]}`);
  if (answer?.code === 'refused' && answer.said) return t('pagesGmailImap.refused', {said: answer.said});
  return answer?.error || t('pagesGmailImap.failed');
}
