// Explicit per-profile notification copy; no global mutable delivery language or finished-message rewriting.
import {renderCopy} from '../shared/app-core/notification-copy.js';
import en from './catalogs/user-notifications/en.js';
import de from './catalogs/user-notifications/de.js';
import fr from './catalogs/user-notifications/fr.js';
import it from './catalogs/user-notifications/it.js';
import es from './catalogs/user-notifications/es.js';
import ro from './catalogs/user-notifications/ro.js';
import ru from './catalogs/user-notifications/ru.js';
import {messages as screen} from './catalogs/pages/next-step.js';
const catalogs = {en, de, fr, it, es, ro, ru};
/** Select a trusted per-message template before inserting raw values; numeric count selects plurals and shown formats that count. */
export const notificationText = (locale, key, variables = {}) => renderCopy(catalogs, locale, key, variables);
// The waiting message's headings for the Applying screen's Needs you sections are that screen's own titles (catalogs/pages/next-step.js), so the message and the screen say the same thing.
const SCREEN = {waitOne: 'oneTitle', waitAnswer: 'answerTitle', waitRestart: 'restartTitle'};
/** The waiting message's words in `locale` (lib/waiting-message.js): notificationText, with the screen's section titles for those groups, each with its count. */
export const waitingWords = locale => (key, variables = {}) => {
  if (!Object.hasOwn(SCREEN, key)) return notificationText(locale, key, variables);
  const said = renderCopy(screen, locale, SCREEN[key], variables);
  const shown = new Intl.NumberFormat(Object.hasOwn(screen, locale) ? locale : 'en').format(Number(variables.count) || 0);
  return key === 'waitOne' ? said : `${said} (${shown})`;   // the first section's title says its count already
};
