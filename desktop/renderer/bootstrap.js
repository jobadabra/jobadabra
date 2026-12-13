// Resolve display language before importing pages so module-level labels start in the selected language.
import {setLocale} from '../i18n/index.js';
import '../i18n/screens.js';
import '../i18n/ai-engines.js';   // index.html's key boxes for Google and OpenRouter use these words, and the page is translated before app.js loads
import '../i18n/notice-history.js';   // the menu bell's static words
import {translate} from './i18n-dom.js';
import {startWithLocale} from './locale-start.js';

await startWithLocale({read: () => window.pilot.locale?.(), apply: async state => {
  document.documentElement.lang = setLocale(state.locale);
  translate(document.body);
  const {init: language} = await import('./pages/language.js');
  language(state);
}, start: () => import('./app.js'), onUnavailable: () => window.dispatchEvent(new Event('pilot-outdated'))});
