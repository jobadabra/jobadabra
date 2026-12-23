// Where an answer of the AI came from, for the record of how each answer came about (desktop/lib/answer-chain.js): which of the person's texts it was given, and which of them holds the line it quoted.
// Only the names of places leave this module, never a line of theirs: the result of the answer call may be passed on whole (extension.js answerForm). Guard: app-core/test/answer-chain-fill.test.js.
const plain = (text) => String(text ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();   // words only: a saved line may hold marks (**bold**) its quote leaves out
const SHORTEST = 6;   // a shorter quote ("Yes") is in every text

// The answer call's context (extension.js answerContext), by the names the person knows them by.
const placesOf = ({ profile = '', standard = '', cvFacts = '', search = '', kit = null, mine = [] } = {}) => [
  ['your answer for this job', (mine || []).map((a) => `${a.question || ''}: ${a.answer ?? ''}`).join('\n')], ['What we learned', standard], ['Profile', profile], ['CV', cvFacts],
  ['kit', (kit?.answers || []).map((a) => `${a.question || ''}: ${a.answer ?? ''}`).join('\n')], ['your search settings', search]];

/** `answers`: [{field, source?}] (source: the saved line the AI quoted). -> {read: the places that held any text, from: {<field>: the place that holds its quote}}. */
export function answersFrom(answers, context) {
  const places = placesOf(context).map(([name, text]) => [name, plain(text)]).filter(([, text]) => text);
  const from = {};
  for (const { field, source } of answers || []) {
    const quote = plain(source), found = quote.length >= SHORTEST && places.find(([, text]) => text.includes(quote));
    if (found) from[field] = found[0];
  }
  return { read: places.map(([name]) => name), from };
}

/** A short mark of a prompt's text, so two answers can be told to come from the same words or not. */
export function promptMark(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
