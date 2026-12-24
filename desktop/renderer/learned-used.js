// How many of the last forms used a record of What we learned: the forms with an answer that quoted its saved line. Pure.
// Invariant: no quote, no count (owner, 24 Dec 2026: "used in N forms" only from a real count; no count, no text). Guard: test/unit/renderer/learned-used.test.js.
const plain = text => String(text ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();   // the AI copies a line with or without its marks (app-core/src/declared-facts.js)
const SHORTEST = 8;   // a shorter quote ("No") is in every line

/** quotes: [[lines quoted on one form], …] (lib/learned-sources-handlers.js) -> the number of forms that quoted the line `question: value`. */
export function usedIn(quotes, question, value) {
  const line = ` ${plain(`${question} ${value}`)} `, said = ` ${plain(value)} `;
  const names = quote => { const words = ` ${plain(quote)} `; return words.trim().length >= SHORTEST && line.includes(words) && (words.includes(said) || said.includes(words)); };   // the topic alone is no use of its answer
  return plain(value) ? (quotes || []).filter(form => form.some(names)).length : 0;
}
