// Run again: presses the task's own Run button, for the run panel's footer and the stop toast's Try again.
// Guarded by the tests that read the activity-*.js sources (desktop/test/activity-source.js).
import {rerunSites} from '../visits-card.js';
import {shared} from './shared.js';
import {runButton, kindOf} from './activity-basics.js';

// "Run again": the task's own Run button on the Actions page, so it queues, joins and reports like any other run (a browser run: the dialog ticks this run's sites).
export function rerunKind(kind, sites) {
  if (kind === 'visits' && sites) shared.visitsPreselect = sites;
  runButton(kind)?.click();
}
export const rerunTask = run => rerunKind(kindOf(run), kindOf(run) === 'visits' ? rerunSites(run.log || []) : null);
