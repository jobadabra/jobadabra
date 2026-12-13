// The daily message's copy in the person's own language (lib/daily-parts.js); no global delivery language.
import {renderCopy} from '../shared/app-core/notification-copy.js';
import en from './catalogs/daily-message/en.js';
import de from './catalogs/daily-message/de.js';
import fr from './catalogs/daily-message/fr.js';
import it from './catalogs/daily-message/it.js';
import es from './catalogs/daily-message/es.js';
import ro from './catalogs/daily-message/ro.js';
import ru from './catalogs/daily-message/ru.js';
const catalogs = {en, de, fr, it, es, ro, ru};
/** One text of the daily message in `locale`; a numeric `count` picks the plural and is shown as {shown}. */
export const dailyText = (locale, key, variables = {}) => renderCopy(catalogs, locale, key, variables);
