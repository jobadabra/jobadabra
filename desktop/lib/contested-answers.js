// A saved answer the person has two versions of ("Yes (two answers: No)", renderer/answers-model.js) as a form fill reads it: open, with neither version, so its AI never picks one for them.
// Why (23 Dec 2026, A263): the fill read the whole line and could write either answer. The page itself is never changed: the person picks in What we learned.
// The ❓ is one of our own marks: a value that holds it is never typed (extension/our-marks.js). Guarded by test/unit/main/learn-later.test.js.
import {labelledLine, valueOf} from '../renderer/answers-model.js';
import {splitMark} from '../renderer/question-kind.js';

export const UNDECIDED = '❓ the person has two different answers saved and has not picked one: leave this question to them';
const contested = value => valueOf(splitMark(String(value).trim()).text).state === 'conflict';

function openLine(line) {
  if (!line.includes('(two answers:')) return line;
  const cells = line.split('|');   // a table row, with or without its outer bars (the store's text has none)
  if (cells.length > 1 && cells.some(contested)) return cells.map(cell => (contested(cell) ? ` ${UNDECIDED} ` : cell)).join('|').trimEnd();
  const [, bullet, rest] = line.match(/^(\s*(?:[-*]\s+)?)(.*)$/), said = labelledLine(splitMark(rest).text);
  return said && contested(said.raw) ? `${bullet}${said.head} ${UNDECIDED}` : line;
}

/** The answers page's text for a fill: every line with two answers is open. */
export const withoutContested = text => String(text ?? '').split('\n').map(openLine).join('\n');
