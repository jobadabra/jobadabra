// After Tailor CV: the job's score with what the tailored CV now shows (engine: src/desktop_tailored.py), for the ring's violet gain (owner, 12 Dec 2026).
// A score that cannot be made never fails the tailoring: the ring keeps its number and the app log says why. Guard: test/unit/main/score-after-tailoring.test.js.
import {log as appLog} from './log.js';
import * as pipeline from './pipeline.js';

/** anew: the person just added to their Experience, so the fit is judged again too, not only the CV. The job at `url` scored again against its tailored CV -> {score: {fit, evidence}} for the run's answer, or null: nothing to look at (a score made before the requirements list) or the check failed. */
export async function scoreAfterTailoring(storage, url, {anew = false, run = pipeline.run} = {}) {
  try {
    const {code, stdout} = await run(storage, ['src.desktop', 'score-tailored', '--url', String(url), ...(anew ? ['--anew'] : [])]);
    const found = code === 0 ? JSON.parse(stdout.trim().split('\n').pop()) : null;
    if (!found?.scored) { appLog('cv', 'score after tailoring: not made', {why: found ? 'no requirements list yet' : `exit ${code}`}); return null; }
    appLog('cv', 'score after tailoring', {from: found.evidence?.before, to: found.fit});
    return {score: {fit: found.fit, evidence: found.evidence}};
  } catch (error) { appLog('cv', 'score after tailoring: not made', {why: error.message}); return null; }
}
