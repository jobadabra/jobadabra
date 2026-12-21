// How many open questions of a form check the person's saved facts answer (lib/check-facts.js), as one PostHog event per look-up: `check_facts` {asked, answered, open, no_reply, from_profile, from_answers, from_cv: where the answers came from}.
// Why (A76, 21 Dec 2026, by the owner's rule "detect all bugs … before they think to report"): the check asked for facts the person had saved and only a person reading the screen saw it. `answered` falling to 0 while
// `asked` stays, or `no_reply` rising, says on every install that the look-up stopped working. Counts only, never a question, an answer or a site; nothing leaves with Technical reports off (lib/analytics.js).
// Guard: test/unit/main/check-facts.test.js.
let track = () => {};
/** `fn(name, props)`: PostHog's track; called once at start (lib/telemetry-handlers.js). */
export const startFactCounts = fn => { track = fn; };
const count = value => Math.max(0, Math.min(100, Math.round(Number(value)) || 0));
/** One look-up's counts; one that asked nothing (every result kept) says nothing. */
export function factsLookedUp({asked, answered, open, noReply, fromProfile, fromAnswers, fromCv} = {}) {
  if (count(asked)) track('check_facts', {asked: count(asked), answered: count(answered), open: count(open), no_reply: count(noReply), from_profile: count(fromProfile), from_answers: count(fromAnswers), from_cv: count(fromCv)});
}
