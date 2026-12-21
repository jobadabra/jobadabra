// The boxes of a hidden form as they stood, ticked by hand or by an answer, or cleared by hand, kept with it (lib/kept-forms.js) so a reopened form stands as they left it. Pure.
// Why (owner, 20 Dec 2026, asked in session fa: "Yes, same words only (Recommended)", agreements included, also under Full automation): the same agreement is not asked twice, a changed one is.
// Invariant: a tick the Consent setting made is never kept (that setting decides again), with every word beside the box; the page puts one back only where those words are the same
// (extension/page/fill-checks.js putBackBoxes). Guard: app-core/test/kept-boxes.test.js.
const MAX_BOXES = 500, MAX_WORDS = 8000;   // a longer text is not kept: cut words could never prove the same agreement
const idOf = box => `${box.key}\n${box.value}`, proofOf = box => `box\n${idOf(box)}`;
const cleared = box => !box.given && box.checked === false;
// Whether this read ends the person's "no" to a box: their own click does (`hand`, page/fill-checks.js setByHand), or a tick on the same words, or their clearing it again whatever it says now.
// Why (coordinator 27, 21 Dec 2026): a newsletter box they had cleared came back with other words, ticked by the site or by the Consent setting; the read took that for their answer, and Full automation could send it.
const answeredAgain = (was, {boxes, every}, byPerson) => {
  const same = list => (list || []).filter(box => idOf(box) === idOf(was)), ticked = box => box.checked && (box.hand || box.words === was.words);
  return byPerson && (same(boxes).some(box => !box.checked || ticked(box)) || same(every).some(ticked));
};

/** The next kept boxes from the last ones and a fresh read (live.mjs SNAPSHOT `boxes`: the person's, `seen`: every box the page has): one the page does not show stays, and a box now
 * read without their hand is let go only when the form was theirs at that read (`byPerson`): a fill that has not put it back yet takes nothing away.
 * `given`: the mark of an answer to a several-choice question from the drawer, '1.<when>' ticked or '0.<when>' left empty (extension/page/tick-ask.js).
 * Why (Codex on #5041, 21 Dec 2026): a read by the run took the page's own change for the person's answer, and Full automation then compared the page with itself. Such an answer changes only by their hand on a marked
 * box, or by a newer answer of theirs; a box the page set, drew again or took away leaves it as it was, so the form is not proven theirs. */
export function keptBoxes(old = [], {boxes = [], seen = [], every = []} = {}, {byPerson = false} = {}) {
  const before = new Map((old || []).map(box => [idOf(box), box]));
  const stays = box => cleared(box) && !answeredAgain(box, {boxes, every}, byPerson);
  const shown = new Set(byPerson ? seen : []), next = new Map((old || []).filter(box => box.given || stays(box) || !shown.has(box.key)).map(box => [idOf(box), box]));
  for (const {key, value, words, checked, given, name} of boxes || []) {
    const was = before.get(idOf({key, value}));
    if (was?.given && (!given || (given === was.given && (!byPerson || was.words !== words)))) continue;   // `next` holds it already
    if (was && !given && stays(was)) continue;
    const on = given && !byPerson ? given.startsWith('1') : checked === true;
    if (key && words && String(words).length <= MAX_WORDS) next.set(`${key}\n${value}`, {key: String(key), value: String(value ?? ''), words: String(words), checked: on, ...(given ? {given, name: String(name || '')} : {})});
  }
  return [...next.values()].slice(-MAX_BOXES);
}

/** The options the person picked in the drawer (`given`) and the boxes they cleared, each proven to stand in the page as they left it, as their other answers are (kept-theirs.js `proven`). `before`: the last proof; the read: its `boxes` and `seen`; a box
 * the page does not have now (a step already passed) keeps its last proof. Why (Codex on #5041, 21 Dec 2026): a form can use the same box for another option, or tick one it adds to the question, so the words must be the
 * ones they answered, and nothing else of that question may be ticked. A box they cleared is compared with every box of the page (`every`), whoever set it: changed words prove nothing, so the job waits for them. -> [keys] */
export function provenBoxes(before = [], kept = [], {boxes = [], seen = [], every = []} = {}) {
  const now = new Map((boxes || []).map(box => [idOf(box), box])), shown = new Set(seen || []), known = new Set(before || []);
  const given = kept.filter(box => box.given), theirs = new Set(given.map(idOf)), partOf = (box, other) => other.key === box.key || (!!box.name && other.name === box.name);
  const added = box => (boxes || []).some(other => other.checked && !theirs.has(idOf(other)) && partOf(box, other));
  const holds = (box, read) => read.checked === box.checked && read.words === box.words;
  const stands = box => !added(box) && (now.has(idOf(box)) ? holds(box, now.get(idOf(box))) : shown.has(box.key) ? !box.checked : known.has(proofOf(box)));
  const left = box => { const same = (every || []).filter(other => idOf(other) === idOf(box)); return same.length ? same.every(other => holds(box, other)) : !shown.has(box.key) && known.has(proofOf(box)); };
  return [...given.filter(stands), ...kept.filter(cleared).filter(left)].map(proofOf);
}
/** Whether every option the person picked, every one they left empty beside it, and every box they cleared is proven to be in the page as they left it. */
export const boxesProven = kept => { const proven = new Set(kept?.proven || []); return (kept?.boxes || []).every(box => !(box.given || cleared(box)) || proven.has(proofOf(box))); };
