// Where the Applying screen puts a waiting application's row, for the "waiting for you" message (lib/waiting-groups.js): Ready to send, or the Needs you section its next step is in.
// Registered by the app (lib/app-notify.js, waiting-message.js usePlaceOf), so the apply controller, which loads waiting-message.js, does not load the screen's modules (page-cases.yml paths).
import {nextStep, sectionOf} from '../renderer/next-step.js';
import {filledAhead, wasReady} from '../renderer/ready-groups.js';

/** item: {reason, background?} (`background`: the hand-over's saved state, lib/background-apply-store.js; without one, a hand-over of that reason) -> 'review' (Ready to send) or 'one', 'answer', 'restart'. */
export function placeOf(item) {
  const held = item?.background || {state: 'needs_user_handoff', reason: item?.reason || ''};
  if (wasReady(held) || filledAhead(held)) return 'review';
  return sectionOf(nextStep({kind: 'form', background: held})[0]) || 'answer';
}
