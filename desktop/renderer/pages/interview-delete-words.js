// What Delete on an interview says it removes: from this Mac, or, for a moved account, from our servers too (the owner's words, 1 Jan 2027).
import {t} from '../../i18n/index.js';
import {byStore, inAccount} from '../store-words.js';

/** The tooltip of Delete on an interview: what it removes, for the account, Notion or this computer. */
export const deleteTitle = () => (inAccount() ? t('pagesControlStatus.deleteInterviewAccount') : byStore(t('pagesControlStatus.deleteInterviewNotion'), t('pagesControlStatus.deleteInterviewLocal')));
/** The question before a saved interview is deleted: its words for the account, Notion or this computer. */
export const deleteAsk = title => (inAccount() ? t('pagesControlStatus.deleteInterviewAsk', {title}) : byStore(t('pagesDynamicFocusInterviews.m211', {title}), t('pagesDynamicFocusInterviews.m212', {title})));
