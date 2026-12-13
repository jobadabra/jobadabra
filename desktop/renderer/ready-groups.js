// Applying → Ready to send: which jobs stand in which of its three groups, from the job's ONE stored check and the forms the hidden browser holds. Pure, no window, no I/O.
// The verdict is modeOfRead (apply-triage-mode.js), the same one the Jobs chip, the Full automation split and the schedule (lib/scheduled-apply.js) read; nothing is judged here.
// Guard: test/unit/renderer/ready-groups.test.js.
import {modeOfRead} from './apply-triage-mode.js';

/** submit: filled, only Submit is left. auto: the check found nothing for the person to do. needs: the person has to answer, sign in or pass a check first. */
export const READY_GROUPS = Object.freeze(['submit', 'auto', 'needs']);
const OPEN = new Set(['unreviewed', 'saved']);

const HANDED = new Set(['needs_user_handoff', 'manual_submit_required']);   // a filled form the hidden browser gave back: a missing answer, a captcha, a stop

// A form our server filled completely (lib/cloud-runs.js FILLED): handed back with only Submit left. One that stopped there at a question or a robot check has another reason and needs the person.
const filledAway = held => HANDED.has(held.state) && held.reason === 'filled_on_server';

/**
 * -> {submit: [{session}], auto: [{job, read}], needs: [{session} | {job, read}]}, best score first; in `needs` the forms already filled come before the jobs only checked.
 * A job with an application going on is only its session; a job never checked, not eligible or not readable is in none.
 * `readOf(url)` gives a job's check or null; `sessions` is the Applying list.
 */
export function readyGroups(jobs = [], sessions = [], readOf = () => null) {
  const open = sessions.filter(item => !item.outcome), going = new Set(open.map(item => item.url));
  const inState = fits => open.filter(item => item.background && fits(item.background)).map(session => ({session}));
  const groups = {submit: inState(held => filledAway(held) || (held.mode === 'fill' && held.state === 'ready_for_review')), auto: [], needs: []};
  for (const job of jobs) {
    const read = OPEN.has(job.status) && !going.has(job.url) ? readOf(job.url) : null;
    if (!read || read.unreadable === true) continue;
    const {mode} = modeOfRead(read);
    if (mode === 'auto') groups.auto.push({job, read});
    else if (mode !== 'none') groups.needs.push({job, read});
  }
  for (const name of ['auto', 'needs']) groups[name].sort((a, b) => (b.job.fit ?? -1) - (a.job.fit ?? -1));
  groups.needs.unshift(...inState(held => HANDED.has(held.state) && !filledAway(held)));
  return groups;
}
/** How many jobs the tab holds, the number beside its name. */
export const readyCount = groups => READY_GROUPS.reduce((sum, name) => sum + groups[name].length, 0);
