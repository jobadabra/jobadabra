// The one line in the footer of a run's panel: what to do next, or that nothing is asked of you (owner, 23 Dec 2026, on the approved design: every state has a clear next step).
// Pure; drawn by pages/activity-render.js beside the buttons it speaks about. Guarded by test/unit/renderer/run-next.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {runWarned} from './run-status.js';

// What a clean run's own next step (run-compact.js NEXT) is about, per kind. A kind without a line here says there is nothing to do.
const STEP = {search: 'jobs', visits: 'jobs', today: 'matches', rescore: 'matches', kits: 'documents', tailor: 'documents', prepare: 'documents', mail: 'answer', scout: 'employers',
  interview: 'interviews', prep: 'interviews', interviewInsight: 'interviews', rejection: 'interviews'};
// Their card carries its own "Next step" block: a second line would say it twice.
const OWN_STEP = new Set(['insight', 'weekly']);

/**
 * The footer's line for `run`, or ''. hint: the box's own way out ("Add credits, then run it again."); next: the run offers its next step (a button beside the line);
 * rerun: its button is Run again; helping: the panel lists ways to widen the search.
 */
export function nextLine(run, {kind = run?.kind, hint = '', next = false, rerun = false, helping = false} = {}) {
  if (!run) return '';
  if (run.waiting) return t('pagesRunPanel.waits');
  if (run.live) return t('pagesRunPanel.live');
  if (hint) return hint;
  if (rerun) return t('pagesRunPanel.runAgain');
  if (run.ok === false || run.off || run.skipped) return '';   // its title says why, its button is the fix
  if (next && STEP[kind]) return t(`pagesRunPanel.${STEP[kind]}`);
  if (helping) return t('pagesRunPanel.widen');
  if (runWarned(run)) return '';   // something is left (a site that stopped): its rows carry the way on, never "nothing to do"
  return OWN_STEP.has(kind) ? '' : t('pagesRunPanel.nothing');
}
