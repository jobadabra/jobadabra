// Registers the quit pop-up's words for the main process (the rows) and the window (the rest): lib/quit-popup-handlers.js and renderer/pages/quit-popup.js.
import {registerMessages} from './index.js';
import {messages} from './catalogs/quit-popup.js';

for (const [locale, words] of Object.entries(messages)) registerMessages(locale, 'quitPopup', words);
export {t} from './index.js';
