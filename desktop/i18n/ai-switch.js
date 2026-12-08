// Register the AI switch's words in every app language (renderer/pages/ai-engine.js pop-ups, renderer/ai-switch-guard.js): "Switched to <name> · Undo",
// "Switched back to <name>", "API key saved · works" / "API key rejected: <reason>", and the guard's "Your AI isn't working yet" with its reasons and buttons.
import {registerMessages} from './index.js';
import en from './catalogs/ai-switch/en.js';
import de from './catalogs/ai-switch/de.js';
import fr from './catalogs/ai-switch/fr.js';
import it from './catalogs/ai-switch/it.js';
import es from './catalogs/ai-switch/es.js';
import ro from './catalogs/ai-switch/ro.js';
import ru from './catalogs/ai-switch/ru.js';
for (const [locale, messages] of Object.entries({en, de, fr, it, es, ro, ru})) registerMessages(locale, 'aiSwitch', messages);
