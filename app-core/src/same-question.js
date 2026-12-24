// Whether two texts are one question when one of them was cut at 120 characters: the form's report, the panel and the drawer saved answers under a question's first 120 characters until 24 Dec 2026.
// Why (A334, owner, 24 Dec 2026: "I answered this questions so many times. Why this knowledge it's not being saved on my profile ?"): the cut line was saved, the next form asked the whole question, and no exact look-up found it.
// Invariants: pure, no import, so the app, its window and the engine share it; a match is exact words from the start, never by meaning; two whole questions that begin with the same cut text match none (asked, never guessed); nothing saved is changed or removed here.
// Guard: app-core/test/same-question.test.js.

/** Where a question was cut. */
export const CUT_AT = 120;
/** The longest question kept with an answer: a store's line holds about 2,000 characters, question and answer together. */
export const QUESTION_MAX = 1500;
const SHORTEST_CUT = 112;   // a cut text loses a trailing space, a required star or a doubled space afterwards
const words = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Whether a saved question's text can be one that was cut: as long as the cut, and not ending as a whole question does. */
export function looksCut(question) {
  const text = String(question || '').trim();
  return text.length === CUT_AT || (text.length >= SHORTEST_CUT && text.length < CUT_AT && !/[?？؟;.!:]\s*\*?$/.test(text));
}

/** Whether `saved` is `asked`, word for word, or its cut beginning. */
export function sameQuestion(saved, asked) {
  const one = words(saved), other = words(asked);
  return !!one && (one === other || (looksCut(saved) && String(asked || '').trim().length > String(saved).trim().length && other.startsWith(one)));
}

/** The texts a question may be filed under: itself, and its cut beginning when it is longer. */
export const filedAs = (question) => { const text = String(question || '').trim(); return text.length > CUT_AT ? [text, text.slice(0, CUT_AT).trim()] : [text]; };

/** A saved line's two halves, for a question known to be cut: "<question>: <answer>" -> {lead, question, answer}, or null when its question was not cut. */
function cutLine(line) {
  const [, lead, text] = /^(\s*(?:[-*•]\s+)?)(.*)$/.exec(line);
  for (let at = text.indexOf(':'); at >= 0 && at <= CUT_AT + 1; at = text.indexOf(':', at + 1)) {
    const question = text.slice(0, at), answer = text.slice(at + 1).trim();
    if (answer && looksCut(question)) return { lead, question, answer };
  }
  return null;
}

/**
 * The saved text as a fill reads it: a line saved under a cut question says the whole one of `asked` (the form's questions). A cut line two of them fit stays as it is, and one whose whole question has a line of its own
 * is left out: that line is the newer answer. The saved page itself is not touched.
 */
export function withWholeQuestions(text, asked) {
  const long = [...new Set((asked || []).map((label) => String(label || '').replace(/\s+/g, ' ').replace(/\s*\*\s*$/, '').trim()))].filter((label) => label.length > SHORTEST_CUT);
  if (!text || !long.length) return text;
  const lines = String(text).split('\n'), plain = lines.map(words);
  return lines.flatMap((line) => {
    const cut = cutLine(line), fits = cut ? long.filter((label) => sameQuestion(cut.question, label)) : [];
    if (new Set(fits.map(words)).size !== 1 || words(fits[0]) === words(cut.question)) return [line];
    return plain.some((other) => other.startsWith(`${words(fits[0])} `)) ? [] : [`${cut.lead}${fits[0]}: ${cut.answer}`];
  }).join('\n');
}

/** The one saved line a quote of the whole question and its answer means, when that line's question was cut; '' when none or several do. */
export function cutLineOf(quote, lines) {
  const said = words(quote);
  const found = lines.filter((line) => { const cut = cutLine(line); return cut && words(cut.answer) && said.length > words(line).length && said.startsWith(words(cut.question)) && said.endsWith(` ${words(cut.answer)}`); });
  return found.length === 1 ? found[0] : '';
}
