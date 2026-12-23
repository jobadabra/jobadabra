// Whether each application's form waits on a cover letter the app has not got ready (A135): one more left in the drawer's count, and the drawer drawn again when it changes.
// Owner, 22 Dec 2026, via coordinator 27, AskUserQuestion: "Ship, and count it (Recommended)". Set by the letter row's own check (pages/session-form-card.js showBefore).
const open = new Map();   // session id → true while its letter is not ready
let changed = () => {};

/** -> 1 while application `id`'s form waits on a cover letter the app has not got ready, else 0: what the drawer adds to its "N left". */
export const letterLeft = id => (open.get(id) ? 1 : 0);

/** Record what the letter row's check found for `item`; when that changes, `changed(item)` draws the drawer again (its count follows). */
export function noteLetter(item, missing) {
  if (!!open.get(item.id) === !!missing) return;
  open.set(item.id, !!missing);
  changed(item);
}

/** `fn(item)`: what draws the drawer again when an application's letter state changes (pages/session-next-step.js). */
export const onLetterChange = fn => { changed = fn; };

/** A letter the form did not keep, on a form still open for the person: one item of the drawer's list, finished in the live preview. Pure. */
export const letterDropped = (background, form) => !!background && background.state !== 'ready_for_review' && form?.letterAsked === true && form.letterFailed === true && form.letterGiven !== true;   // words-ok: our own state id
