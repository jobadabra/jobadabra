// The words for an AI that stopped (renderer/ai-stop.js), in a language named by the caller: the window, the system notices and the run cards share them.
// A module of its own, below run-status.js and completion-notices.js: it imports neither, nor the generated shared/ folder, so every one of them can read it with no import loop.
// The words live in catalogs/completion-notices/*.js (aiStop*, aiPaused*, aiSwitch, addedNoScore). Guard: test/unit/renderer/ai-stop.test.js.
import {stopWords} from '../renderer/ai-stop.js';
import en from './catalogs/completion-notices/en.js';
import de from './catalogs/completion-notices/de.js';
import fr from './catalogs/completion-notices/fr.js';
import it from './catalogs/completion-notices/it.js';
import es from './catalogs/completion-notices/es.js';
import ro from './catalogs/completion-notices/ro.js';
import ru from './catalogs/completion-notices/ru.js';
const catalogs = {en, de, fr, it, es, ro, ru};

/** One of these words in `locale` (English when the language has none), with its {name} or {reason} filled in. */
export const stopText = (locale, key, variables = {}) => (catalogs[locale]?.[key] ?? en[key]).replace(/\{(\w+)\}/g, (placeholder, name) => variables[name] ?? placeholder);
/** Why an AI stopped (renderer/ai-stop.js aiStop), to follow a colon: "your Gemini key reached its limit"; no full stop. */
export const stopReason = (stop, locale = 'en') => { const {key, name} = stopWords(stop); return stopText(locale, key, {name}); };
/** The same as a title: "Your Gemini key reached its limit". */
export const stopTitle = (stop, locale = 'en') => stopReason(stop, locale).replace(/^\p{Ll}/u, letter => letter.toLocaleUpperCase(locale));
// The next step's words for the person's own AI, by stop reason; any other reason: fix it in that AI.
const NEXT = {signedOut: 'aiStopNextSignIn', limit: 'aiStopNextLimit', freeLimit: 'aiStopNextLimit'};
/** Whose side a stop is on, as the toast's {title, body, ours}: the person's own AI ("Your AI: …, nothing is wrong on Jobadabra's side") or ours, an answer we could not use
 * ("…reported to us"). `task`: the run's name. Why (owner, 16 Dec 2026, via coordinator 27: "Either user subscription works, other not"; the words approved as rendered): the old toast
 * never said whose side it was and only offered "Switch AI"; both kinds now offer "Try again" (pages/activity-panel.js). Pure; a reason with no words of its own gets "fix it in <AI>"; English when a language lacks a word. */
export function stopToast(stop, task, locale = 'en') {
  const {name} = stopWords(stop);
  if (stop.reason === 'unusable') return {ours: true, title: stopText(locale, 'aiStopOurs', {name}), body: stopText(locale, 'aiStopOursBody', {task})};
  const next = stopText(locale, NEXT[stop.reason] || 'aiStopNextFix', {name});
  return {ours: false, title: stopText(locale, 'aiStopYours', {reason: stopReason(stop, locale)}), body: stopText(locale, 'aiStopYoursBody', {task, next})};
}
stopToast.label = locale => stopText(locale, 'aiTryAgain');
