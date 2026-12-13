// "Tailor your CV first?" before an application, the rules (owner, 13 Dec 2026, "Offer before applying"): asked only when tailoring can raise the job's score and it has no tailored CV yet; "Apply as is" twice in a row
// stops the question; Settings → Apply turns it on again. The same switch decides whether "Tailor each CV first" opens ticked in Apply to jobs. Pure. Guard: test/unit/renderer/tailor-first.test.js.
import {ringGain} from './score-gain.js';
import {canTailor} from './tailor-run.js';

const AS_IS_LIMIT = 2;
/** Whether the app offers to tailor first: on until the person turned it off, or said "Apply as is" twice in a row. */
export const offerOn = settings => settings?.tailorOffer?.off !== true;
/** The gain to offer before this job's application ({possible, to}), or null: nothing to win, a tailored CV already, or the offer is off. */
export function offerFor(job, settings) {
  const gain = offerOn(settings) && canTailor(job) ? ringGain(job) : null;
  return gain?.possible ? gain : null;
}
/** What an answer changes in the settings: 'tailor' starts the count again, 'asIs' adds one and turns the offer off at the second. */
export function offerAfter(settings, said) {
  const asIs = said === 'asIs' ? (settings?.tailorOffer?.asIs || 0) + 1 : 0;
  return {tailorOffer: asIs >= AS_IS_LIMIT ? {off: true, asIs: 0} : {off: false, asIs}};
}
