// Registers the words of the Google and OpenRouter engines (catalogs/ai-engines.js) as 'aiEngines.<key>', for the window and the main process.
import {registerMessages, SUPPORTED_LOCALES} from './index.js';
import {rows} from './catalogs/ai-engines.js';
for (const [column, locale] of SUPPORTED_LOCALES.entries()) registerMessages(locale, 'aiEngines', Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[column]])));
