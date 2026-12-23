// Whether an answer only repeats what the person's own data says: then it teaches nothing new (desktop/lib/learnings.js fromFill).
// Why (owner, 23 Dec 2026): "if it came from CV and profile and it was a clear evidence... then we don't need to save it in What we learned... because that thing we already knew".
// The code decides it, never the AI's word alone: the line it quoted is one of theirs, and none of our own unconfirmed marks (declared-facts.js savedLines leaves those out), so an answer resting on a guess is a guess.
// Guard: app-core/test/stated-answer.test.js.
import { lineOf } from './declared-facts.js';

/** The extension's tag on an answer its AI gave on the page (extension/answer-chain.js AI_SOURCE, which cannot import this; the test holds them equal). A tag in the run record, never shown. */
export const ON_PAGE = 'Claude (on the page)';
const SETTLED = new Set(['work_table', 'notice']);   // counted by the code from the person's own table or notice period (work-answer.js, start-date.js)

/** `answer`: one of the answer call's; `lines`: savedLines of what it was given. */
export const isStated = (answer, lines) => SETTLED.has(answer.computed)
  || (answer.use === 'fill' && !answer.guess && answer.fact !== 'none' && answer.confidence === 'high' && lineOf(answer.source, lines) !== '');
