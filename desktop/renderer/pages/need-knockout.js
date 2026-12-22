// "Needs your attention": a question the employer can reject on by itself stands out in its row, whether it has a proposed answer, an
// empty box or Claude's own question (owner, 9 Oct 2026: suggest the answer anyway, but highlight the knockouts). The test is the one the
// "Before you submit" card uses (pages/session-form-card.js): the AI that read the form in any language (the form's report `knockouts`),
// or the shared pattern. Guarded by test/unit/renderer/need-proposal.test.js.
import {knockoutIcon} from './knockout-mark.js';
import {KNOCKOUT} from '../knockout.js';
import {reviewStates} from './session-needs.js';

export const isKnockout = (item, label) => !!label && (KNOCKOUT.test(label) || (reviewStates.get(item.id)?.knockouts || []).includes(label));

// → the same row, marked: a warning edge and an amber icon after its answer (owner, 22 Dec 2026). Styled in style.css (.ss-need.is-knockout).
export function markKnockout(li, item, label) {
  if (!isKnockout(item, label)) return li;
  li.classList.add('is-knockout');
  (li.querySelector('.ss-need-actions') || li.querySelector('.ss-need-body'))?.append(knockoutIcon());
  return li;
}
