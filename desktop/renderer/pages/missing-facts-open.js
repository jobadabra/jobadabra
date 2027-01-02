// Proactive, once (owner, 18 Oct 2026: "be proactive"): after the first search that follows setup the review drawer opens on the first missing fact (lib/missing-facts.js), so a fresh
// install is asked the most important one at once; the Jobs card keeps counting the rest. Nothing missing, or already offered: nothing opens. Guarded by test/unit/renderer/missing-facts-open.test.js.

export const firstMissing = list => (list || []).find(each => each.details?.kind === 'missing');   // list: Fill your details' items (questionsNow().details)

/** Opens Fill your details once after setup on its first missing fact; -> true when it opened, false when already offered or nothing is missing. open: the drawer opener (tests pass their own). */
export async function openOnceAfterSetup({open = key => import('./question-review.js').then(review => review.openQuestionReview({queue: 'details', start: key}))} = {}) {
  const {shared} = await import('./shared.js'), {loadQuestions, questionsNow} = await import('./jobs-questions.js');   // read when used: the pure part above is tested without a window
  if (shared.state.settings.missingFactsOffered) return false;
  await loadQuestions({force: true});
  const first = firstMissing(questionsNow().details);
  if (!first) return false;
  shared.state.settings = await window.pilot.saveSettings({missingFactsOffered: true});
  await open(first.key);
  return true;
}

const LOOK_MS = 1500;   // Why (2 Jan 2027): soon after the person closes the dialog before it (the same pace as renderer/popup-slot.js follow)
/** After setup: once the first search ended, the LinkedIn question was answered and no other dialog is open, opens the drawer; -> what openOnceAfterSetup says. Everything is injectable for tests. */
export async function openAfterSearch(search, {answered, busy = () => !!document.querySelector('dialog[open]'), wait = () => new Promise(done => setTimeout(done, LOOK_MS)), open = openOnceAfterSetup} = {}) {
  await Promise.resolve(search).catch(() => {});
  await (answered || (await import('./linkedin-consent.js')).linkedinAnswered)();
  while (busy()) await wait();
  return open();
}
