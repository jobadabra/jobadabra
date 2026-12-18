// Explicit saved-language presentation for desktop completion notices and scrubbed private-user error framing.
import {warningReason} from '../renderer/warning-reason.js';
import {aiStop} from '../renderer/ai-stop.js';
import {stopTitle} from './ai-stop-words.js';
import {renderCopy} from '../shared/app-core/notification-copy.js';
import en from './catalogs/completion-notices/en.js';
import de from './catalogs/completion-notices/de.js';
import fr from './catalogs/completion-notices/fr.js';
import it from './catalogs/completion-notices/it.js';
import es from './catalogs/completion-notices/es.js';
import ro from './catalogs/completion-notices/ro.js';
import ru from './catalogs/completion-notices/ru.js';
import {messages as enGuide} from './catalogs/helpers/en-guide.js';
import {messages as deGuide} from './catalogs/helpers/de-guide.js';
import {messages as frGuide} from './catalogs/helpers/fr-guide.js';
import {messages as itGuide} from './catalogs/helpers/it-guide.js';
import {messages as esGuide} from './catalogs/helpers/es-guide.js';
import {messages as roGuide} from './catalogs/helpers/ro-guide.js';
import {messages as ruGuide} from './catalogs/helpers/ru-guide.js';
const guideCatalogs = {en: enGuide, de: deGuide, fr: frGuide, it: itGuide, es: esGuide, ro: roGuide, ru: ruGuide};
const catalogs = {en, de, fr, it, es, ro, ru};
/** Format a trusted authored template with explicit context, never completed run/result/error prose. */
export const completionText = (locale, key, variables = {}) => renderCopy(catalogs, locale, key, variables);
/** Preserve canonical default callers; only an explicit user locale opts into display framing. */
export const completionWords = (locale, key, variables, canonical) => locale === undefined ? canonical : completionText(locale, key, variables);
/** Surround already-scrubbed values with private-user framing without reading credentials, changing reports or rewriting values. */
export function privateErrorNotice(locale, found) {
  const text = (key, variables) => completionText(locale, key, variables);
  // Why (owner, 19 Dec 2026, via coordinator 27, the one look of every Telegram message): a title line, then what went wrong; the extension's version stays in the Sentry event.
  return text('error', {host: found.host ? text('host', {host: found.host}) : '', message: found.message});
}

/** Supply the existing partial-result helper with explicit bundled guide copy and number formatting, without global locale mutation. */
export const completionGuide = locale => ({
  text: (key, variables) => renderCopy(guideCatalogs, locale, key.replace(/^helperGuide\./, ''), variables),
  formatNumber: value => new Intl.NumberFormat(Object.hasOwn(guideCatalogs, locale) ? locale : 'en').format(value),
});

/** What a warned run's pop-up adds after its result: the reason in plain words, when its record has one, then where the detail is. Why (12 Dec 2026, owner): "with warnings" never said what warned. */
export function warnedWords(run, locale = 'en') {
  const why = warningReason(run), stop = aiStop(run);
  if (stop) return ` ${completionText(locale, 'aiStopNext', {reason: stopTitle(stop, locale)})}${why?.key === 'whyDelivery' ? ` ${completionText(locale, why.key, {count: 1})}` : ''}`;   // the AI stopped: its reason and the one step, never a count of steps
  return (why ? ` ${completionText(locale, why.key, {count: why.count})}` : '') + completionText(locale, 'look');
}
/** A result line with the full stop a following sentence needs. */
export const asSentence = text => String(text).replace(/(?<![.!?…])$/, '.');
