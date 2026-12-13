// Which lines of the answers page the app itself wrote as "Question: answer", so a saved answer is told from a section's guidance ("Tone: friendly"), which reads the same.
// Why (13 Dec 2026): an answer typed in the queue or remembered from a form is such a line; every reader took it for guidance, so the AI was never told it was saved and the same question in other words stayed open on every form.
// Invariant: never guessed from the text. Only a question noted here when its line was written counts; a line written before this, or on another computer, stays guidance.
// Guard: test/unit/main/questions.test.js.
import {splitMark} from '../renderer/question-kind.js';
import {keyOf} from '../renderer/question-filter.js';

const KEEP = 400;
const noted = storage => storage.settings?.().answeredLines || [];

/** Notes that the line of this question was just written with its answer. */
export function noteLine(storage, question) {
  const key = keyOf(question);
  if (key && !noted(storage).includes(key)) storage.saveSettings?.({answeredLines: [...noted(storage), key].slice(-KEEP)});
}

/** The question's line left the page: a later text in the same words is the person's own. */
export function dropLine(storage, question) {
  const key = keyOf(question);
  if (noted(storage).includes(key)) storage.saveSettings?.({answeredLines: noted(storage).filter(each => each !== key)});
}

/** -> (text of a line) => {question, answer} when the app wrote it as an answer, else null. A question may hold a ": " of its own, so every place the answer could start is tried against the noted questions. */
export function answeredLines(storage) {
  const known = new Set(noted(storage));
  return line => {
    const text = splitMark(String(line || '').trim()).text;
    if (!known.size || text.includes('❓')) return null;
    for (const {index} of text.matchAll(/:\s/g)) {
      const question = text.slice(0, index).trim(), answer = text.slice(index + 1).trim();
      if (answer && known.has(keyOf(question))) return {question, answer};
    }
    return null;
  };
}
