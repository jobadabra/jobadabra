// The drawer's drafts as the window asks for them, with one log line for each field kept, taken back or refused, so a lost pick can be proven next time (A112). No answer, no question text: the field's id.
import {createHash} from 'node:crypto';

const WHY = new Set(['kept', 'placed', 'refused']);

/** `drafts()`: lib/kept-drafts.js. put(session, question, value|null, why, asks, was) -> {ok}; `asks`: the form's own fields, for the page's name of this one. */
export function draftKeeping(drafts, log) {
  const said = new Map();   // session + field -> the outcome last logged: typing is one line, not one a letter
  const fieldOf = (question, asks) => asks?.find(one => one.label === question)?.key || createHash('sha256').update(question).digest('hex').slice(0, 8);
  function put(session, question, value, why, asks, was) {
    const field = fieldOf(question, asks);
    let ok = false;
    try { ok = drafts().put(session, question, value, was); } catch (error) { log('apply', 'drawer pick not kept', {session, field, code: String(error?.code || 'write-failed')}); return {ok: false}; }
    if (!ok) log('apply', 'drawer pick not kept', {session, field, code: 'refused-by-store'});
    const outcome = !WHY.has(why) ? 'other' : why === 'kept' && value === '' ? 'cleared' : why, at = `${session}\n${field}`;
    if (said.get(at) !== outcome) { said.set(at, outcome); log('apply', 'drawer pick', {session, field, outcome}); }
    return {ok};
  }
  return {of: session => drafts().of(session), put};
}
