// What a Jobs row says and offers while its job has an application at work (owner's screenshot, 18 Dec 2026: right after ⋯ → Full automation the row still read "Saved" with
// "Apply automatically"): the pipeline's own stage words (renderer/pipeline-stage.js, #4849) and one button, Open, from the press on; never a second Apply.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {STAGES, pipelineStage} from './pipeline-stage.js';

/**
 * The row's application at work, or null (none: the row's own status and Apply). `live`: the job's session in the Applying list; `starting`: its Apply press is getting
 * ready or being queued (no session yet: the queue writes to the store first, about 30 s in the owner's log of 18 Dec 2026); `gone`, `formReady`, `paused` and `formShown` as pipelineStage takes them.
 * @returns {{stage: string, label: string, tone: string, ready: boolean}|null} ready: false while no session exists yet (Open waits, busy)
 */
export function rowSession(live, {starting = false, gone = () => false, formReady = false, paused = false, formShown = false} = {}) {
  const stage = live ? pipelineStage(live, gone, formReady, paused, formShown) : starting ? 'filling' : null;
  if (!stage) return null;
  return {stage, label: t(`pagesPipeline.${stage}`), tone: STAGES.find(each => each.name === stage).tone, ready: !!live};
}
