// "22 added · 0 strong matches": the words of the last run's new jobs, shared by the Jobs header, the New card's tooltip and the bottom bar.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';

/** A lastRunNew answer (jobs-view.js) as words; "22 added" alone before the list is loaded. A leaf module: the pages import it, it imports no page (no import cycle). */
export const newWords = ({added, strong}) => [t('pagesDynamicActivity.addedJobs', {added, count: added}), strong != null && t('pagesDynamicActivity.strongMatches', {strong, count: strong})].filter(Boolean).join(' · ');
