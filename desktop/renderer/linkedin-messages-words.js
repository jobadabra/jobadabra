// LinkedIn messages' Connections row, its words (pure, no window): the state line (pages/linkedin-messages-row.js draws it). Guard: test/unit/renderer/linkedin-messages-row.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {date as formatDate} from '../i18n/format.js';

const PAUSED = new Set(['signed-out', 'check', 'no-session']);
/** The state line: "Every 3 hours · last read 13:40", "not read yet", or why it is paused. Pure. */
export function stateWords(state, format = at => formatDate(new Date(at), {hour: '2-digit', minute: '2-digit', hour12: false})) {
  if (PAUSED.has(state.last?.state)) return t('pagesLinkedinMessages.stopped');
  const okAt = state.last?.state === 'done' ? state.last.at : state.okAt;
  return okAt ? t('pagesLinkedinMessages.lastRead', {time: format(okAt)}) : t('pagesLinkedinMessages.notYet');
}

