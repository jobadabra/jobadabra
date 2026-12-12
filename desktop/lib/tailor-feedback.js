// The person's request about a tailored CV (Documents → "Tell the AI what to change") as the tailoring prompt reads it, inside the same limits as ever. Pure; used by lib/kit-handlers.js
// tailorCv. What is new in a request is read and confirmed before (lib/tailor-request.js). Guarded by test/unit/cv/tailor-request.test.js.

/** The request as the tailoring prompt's feedback. use: the facts just confirmed; skip: the ones the person did not confirm. '' when nothing was asked. */
export function asFeedback(words, {use = [], skip = []} = {}) {
  if (!words) return '';
  const lines = facts => facts.map(fact => `"${fact.text}"`).join(', ');
  return `The candidate asks for this: "${words}". Do it as far as the hard rules allow: only facts from the CV and <about_you>, nothing added that isn't there. If part of it has no fact behind it, leave it out and say so in "changes".`
    + (use.length ? ` The candidate just confirmed these as true, so they count as facts of the CV: ${lines(use)}.` : '')
    + (skip.length ? ` The candidate chose not to add these: leave them out completely: ${lines(skip)}.` : '');
}

/**
 * One tailoring's request, ready to use. asked: the prompt's feedback; again: the same before a second try's own line; kept: what the CV's record keeps of it;
 * anew: something was just added to Experience, so the job needs a whole new score.
 */
export function wishOf(request = {}) {
  const ask = String(request.ask || '').trim().slice(0, 1000), asked = asFeedback(ask, request);
  return {asked, again: asked ? `${asked}\n` : '', kept: ask ? {ask} : {}, anew: !!request.use?.length};
}
