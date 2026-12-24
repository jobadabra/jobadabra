// What the person typed or picked on a form goes to the check that keeps it for other jobs (lib/waiting-answers.js, asked by lib/learn-later.js), whoever sends the form, or nobody.
// Why (A334, owner, 24 Dec 2026: "I answered this questions so many times. Why this knowledge it's not being saved on my profile ?"): the panel sends what was typed only when the person presses the site's own Submit;
// with our Send, a closed page or an abandoned form nothing was learned, and the form's kept copy was deleted with their answers once the job was sent.
// Invariants: only answers marked theirs (kept-theirs.js `mine`), never ours or a guess; never one they keep for this job only, a private one, a consent or a permit; each is handed over once; the words are on disk before the form goes;
//   nothing here decides where an answer belongs or writes over a saved one; the log line holds counts only.
// Guard: test/guards/safety/own-answers.test.js.
import {keyOf, looksLikeFieldId} from '../renderer/question-filter.js';
import {filedAs} from './same-question.js';
import {noteAnswered} from './answered-again.js';
import {log as appLog} from './log.js';
import {cached, isJobOnly} from './question-verdicts.js';
import * as waiting from './waiting-answers.js';

/** The longest answer the check reads (lib/learnings.js MAX_ANSWER). */
export const LONGEST = 300;

// Why an answer is not handed over, in fixed words for the count; '' when it is.
function keptBack(known, {label, value}) {
  const entry = filedAs(label).map(text => known[keyOf(text)]).find(Boolean);
  if (looksLikeFieldId(label)) return 'no_question';
  if (isJobOnly(entry)) return 'this_job_only';
  if (entry?.sensitive === true || entry?.reuse === 'consent' || entry?.asks) return 'private';
  return String(value).length > LONGEST ? 'too_long' : '';
}

/** Hands `answers` [{label, value}] of the form at `url` to the check. Throws when they cannot be written: the caller keeps the form. */
export function handOver(storage, answers, {url = '', log = appLog} = {}) {
  if (!answers.length) return;
  const known = cached(storage), counts = {theirs: answers.length, handed: 0}, going = [];
  for (const each of answers) {
    const why = keptBack(known, each);
    if (why) counts[why] = (counts[why] || 0) + 1; else going.push(each);
    noteAnswered(storage, [each.label], why || 'checked', {url});
  }
  waiting.keep(storage, going, {url, beside: true});
  counts.handed = going.length;
  log('answers', "a form's own answers handed over", counts);
}
