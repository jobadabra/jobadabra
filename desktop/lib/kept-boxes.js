// The boxes of a hidden form as they stood, ticked by hand or by an answer, or cleared by hand, kept with it (lib/kept-forms.js) so a reopened form stands as they left it. Pure.
// Why (owner, 20 Dec 2026, asked in session fa: "Yes, same words only (Recommended)", agreements included, also under Full automation): the same agreement is not asked twice, a changed one is.
// Invariant: a tick the Consent setting made is never kept (that setting decides again), with every word beside the box; the page puts one back only where those words are the same
// (extension/page/fill-checks.js putBackBoxes). Guard: app-core/test/kept-boxes.test.js.
const MAX_BOXES = 60, MAX_WORDS = 8000;   // a longer text is not kept: cut words could never prove the same agreement
const idOf = box => `${box.key}\n${box.value}`;

/** The next kept boxes from the last ones and a fresh read (live.mjs SNAPSHOT `boxes`: the person's, `seen`: every box the page has): one the page does not show stays, and a box now
 * read without their hand is let go only when the form was theirs at that read (`byPerson`): a fill that has not put it back yet takes nothing away. */
export function keptBoxes(old = [], {boxes = [], seen = []} = {}, {byPerson = false} = {}) {
  const shown = new Set(byPerson ? seen : []), next = new Map((old || []).filter(box => !shown.has(box.key)).map(box => [idOf(box), box]));
  for (const {key, value, words, checked} of boxes || []) {
    if (key && words && String(words).length <= MAX_WORDS) next.set(`${key}\n${value}`, {key: String(key), value: String(value ?? ''), words: String(words), checked: checked === true});
  }
  return [...next.values()].slice(-MAX_BOXES);
}
