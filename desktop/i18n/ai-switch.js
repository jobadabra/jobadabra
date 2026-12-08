// Register the AI switch's words (Settings → Connections → AI: "Use <name>", "Now using <name>", "API key works · now in use") in every app language.
import {registerMessages} from './index.js';
import en from './catalogs/ai-switch/en.js';
import de from './catalogs/ai-switch/de.js';
import fr from './catalogs/ai-switch/fr.js';
import it from './catalogs/ai-switch/it.js';
import es from './catalogs/ai-switch/es.js';
import ro from './catalogs/ai-switch/ro.js';
import ru from './catalogs/ai-switch/ru.js';
for (const [locale, messages] of Object.entries({en, de, fr, it, es, ro, ru})) registerMessages(locale, 'aiSwitch', messages);
