// Registers the words of the app's own pop-ups and of its toasts' "where a click leads" line, for the main process (lib/app-notify.js) and the window (renderer/own-popup.js, renderer/pages/startup.js).
import {registerMessages} from './index.js';
import {messages} from './catalogs/own-popup.js';

for (const [locale, words] of Object.entries(messages)) registerMessages(locale, 'ownPopup', words);
export {t} from './index.js';
