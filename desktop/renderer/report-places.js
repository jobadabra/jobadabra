// Where a report is sent from, and what each place offers: the reasons to pick and the words about what goes with it. Pure, no window.
// Why (21 Dec 2026, owner: "Report this search or report this apply sessions and normal \"Send feedback\" should have a bit different UIs… It should already know what data it needs to get"):
// a report opens already set for its place; the reasons are what a person notices ("the options here dont' make too much sense for the user"). The codes are the site's (jobadabra-web shared/feedback-about.js).
// Guard: test/unit/renderer/report-places.test.js.
const SEARCH = [['too-few', 'tooFew'], ['not-fit', 'notFit'], ['missing-job', 'missingJob']];
const APPLICATION = [['stuck', 'stuck'], ['wrong-answer', 'wrongAnswer'], ['what-next', 'whatNext'], ['not-sent', 'notSent']];
const PLACES = {
  search: {title: 'searchTitle', ask: 'looksWrong', chips: SEARCH, words: 'missingHint', sent: 'sentSearch'},
  'search-few': {title: 'searchTitle', ask: 'looksWrong', chips: SEARCH, words: 'missingHint', sent: 'sentSearch'},
  'search-failed': {title: 'searchTitle', ask: '', chips: [], words: 'expected', sent: 'sentFailed'},
  application: {title: 'applicationTitle', ask: 'happened', chips: APPLICATION, words: 'anythingElse', sent: 'sentApplication'},
  connect: {title: 'connectTitle', ask: '', chips: [], words: 'anythingElse', sent: 'sentConnect'},
  update: {title: 'updateTitle', ask: '', chips: [], words: 'anythingElse', sent: 'sentUpdate'},   // an update that did not finish (pages/update-dialog.js); owner, 22 Dec 2026: "Yes, as shown (Recommended)"
  'application-end': {title: 'applicationTitle', ask: 'happened', chips: APPLICATION, words: 'anythingElse', sent: 'sentApplication'},
};
/** The window of a place: {title, ask, chips: [[code, word]], words, sent}, each a key of pagesReport. A place without its own window is an app page. */
export const placeOf = about => PLACES[about] || {title: 'problemTitle', ask: '', chips: [], words: 'expected', sent: 'sentPage'};

const EARLIER_NEEDED = 3;   // fewer earlier searches say nothing about what is usual for this person
/** Whether a finished search brought little: nothing, or under the median of this person's earlier finished searches (no fixed number). `runs`: the searches, newest first, the one judged at [0]. */
export function broughtFew(runs = []) {
  const [run, ...earlier] = runs;
  if (!run || run.ok === false || !Number.isInteger(run.new)) return false;
  if (run.new === 0) return true;
  const counts = earlier.filter(one => one.ok !== false && Number.isInteger(one.new)).map(one => one.new).sort((a, b) => a - b);
  if (counts.length < EARLIER_NEEDED) return false;
  const mid = Math.floor(counts.length / 2), median = counts.length % 2 ? counts[mid] : (counts[mid - 1] + counts[mid]) / 2;
  return run.new < median;
}

// An application nothing can go on from, or one that stopped for a reason of ours: its Needs you row offers "Something wrong?".
const DEAD_ENDS = new Set(['PostingClosed', 'CancelRun', 'Refused']);
/** Whether a Needs you row's next step `[name, values]` is a dead end or our own failure (the person's own turn is not). */
export const endedBadly = step => !!step && (DEAD_ENDS.has(step[0]) || !!step[1]?.ending);
