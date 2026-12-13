// Registers the words of the notifications history (the menu's bell, renderer/pages/notices.js and its ⌘K entry).
import {registerMessages} from './index.js';
import {messages} from './catalogs/notice-history.js';

for (const [locale, words] of Object.entries(messages)) registerMessages(locale, 'noticeHistory', words);
export {t} from './index.js';
