// "Learned 3 new things": said once, when a batch (or one application) ends or pauses, never per answer. Owner, 23 Dec 2026, on the picture: "Yes, build it (Recommended)".
// Why: a batch of ten forms would say it ten times, over the person typing the next answer. So what was saved is only counted here, and told when nothing is being prepared or filled and nothing new was learned for a while.
// Invariants: a number only, never a question or an answer; nothing learned says nothing; a question for the person is not counted. The window waits for its other pop-ups to go (renderer/toast-place.js whenClear).
// Guard: test/unit/main/learned-told.test.js.
import {activityText} from '../i18n/activity-notices.js';
import {preparing} from './apply-batch-state.js';
import {log} from './log.js';
import * as terminals from './terminals.js';

const QUIET_MS = 20_000;
const AT_WORK = new Set(['queued', 'preflight', 'filling']);   // lib/background-apply-store.js states: more is coming without the person
const formsAtWork = () => preparing() || terminals.list().some(each => each.background && !each.outcome && AT_WORK.has(each.background.state));

/** deps: {tell(title, body, step), busy, set}. -> {add(count)}: counts what was saved; told once, QUIET_MS after the last one and only while nothing is at work. */
export function createLearnedTold({tell, busy = formsAtWork, set = setTimeout}) {
  let count = 0, turn = 0;
  const later = mine => { set(() => say(mine), QUIET_MS)?.unref?.(); };
  function say(mine) {
    if (mine !== turn || !count) return;   // something newer was learned: its own turn says it all
    if (busy()) { later(mine); return; }
    const said = count;
    count = 0;
    log('learned', 'told what was learned', {count: said});
    tell(activityText('remembered', {count: said}), activityText('learnedBody', {count: said}), activityText('see'));
  }
  return {add(more) { if (!(more > 0)) return; count += more; later(++turn); }};
}

let told = null;
/** Started once with the app's notify (main.js); before that, and in a test, nothing is told. */
export function startLearnedTold(notify) {
  told = createLearnedTold({tell: (title, body, step) => notify(title, body, {view: 'settings', section: 'profile'}, 'good', {step, waits: true})});
}
/** `count` things were saved to What we learned or Your details from a form's answers. */
export const learnedNow = count => told?.add(count);
