// Owns: the employer index downloaded soon after the app starts (src/employer_index.py main), so a search reads its copy; after a search save, src/search_prepared.py downloads it.
// Why (owner, 15 Dec 2026: "the employer list download should happen in the background" · "shortly or immediately after install"): a scheduled search
// downloaded the 16.7 MB list inside its 3 minutes and read 0 of 2,379 sites. Guarded by: test/unit/main/index-early.test.js.
import {log as appLog} from './log.js';

export const START_MS = 5000;   // after the window opens: the app's own start reads first
let running = null;

/** One check now, unless one runs. `run`: pipeline.run. Resolves when it ends; never throws. */
export function checkIndex(storage, run) {
  if (running) return running;
  running = Promise.resolve().then(() => run(storage, ['src.employer_index'])).then(done => {
    if (done?.code !== 0) appLog('index', 'employer index check did not finish', {code: done?.code});
  }).catch(error => appLog('index', 'employer index check did not start', {error: error.message})).finally(() => { running = null; });
  return running;
}

/** At start: one check START_MS after it. Never in the demo. */
export function startIndexChecks({storage, run, DEMO, later = setTimeout}) {
  if (DEMO) return;
  later(() => { void checkIndex(storage, run); }, START_MS);
}
