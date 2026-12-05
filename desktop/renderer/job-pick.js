// Jobs list selection, the pure part (owner, 4 Dec 2026: "Build list selection now", for Tailor for selected): which job can be picked and how a tick
// changes the picked list. The page part is pages/jobs-pick.js. Guarded by test/unit/renderer/jobs-pick.test.js.

// The most jobs one Tailor takes at once (lib/apply.js pickChosen keeps the same cap): about 1-2 minutes of AI each.
export const MAX_PICK = 10;

/** job: a row of the Jobs list. -> true when it can be tailored (it has a code, which the tailored CV is filed under). */
export const pickable = job => !!job?.code;

/** picked: the codes ticked, in order; code: the box just pressed. -> the new list: unticked when it was there, else added while under MAX_PICK. */
export function togglePick(picked, code) {
  if (picked.includes(code)) return picked.filter(each => each !== code);
  return picked.length >= MAX_PICK ? picked : [...picked, code];
}
