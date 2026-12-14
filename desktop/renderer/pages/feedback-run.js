// What is on screen when Send feedback opens: the run (the run panel, or Reports → Run history) and any open dialog's message, so a report made from either says which run, what its log said, or what the dialog answered.
// Read from the panel itself, so a run whose log lives on its Notion page or one still running is the same text the person is looking at.
import {$} from './core.js';
import {shared} from './shared.js';
import {lastActivity} from './activity-render.js';
import {kindOf} from './activity-basics.js';
import {runsTabShown} from './runs-tab.js';
import {pickRun} from '../run-pick.js';

/** {id, kind, trigger, where, startedAt, endedAt, status, summary, log: [lines]} of the run shown now, or null when no run is on screen. The main process redacts and caps it (lib/feedback-bundle.js screenRun). */
export function runOnScreen() {
  if (($('activity-panel').hidden && !runsTabShown()) || !lastActivity) return null;
  const {run} = pickRun(lastActivity, shared.selectedRun);
  if (!run) return null;
  return {id: run.id, kind: kindOf(run), trigger: run.trigger, where: run.where, startedAt: run.startedAt, endedAt: run.endedAt, status: $('activity-status').textContent.trim(),
    summary: run.summary || run.result, log: $('log').textContent.split('\n')};
}

const SAID = '.message, .error, [role="alert"], [role="status"]';
/** [{id, title, says: [texts]}] of the dialogs open now, except feedback's own and ⌘K: only the title and the messages shown, never what was typed. */
export const dialogsOnScreen = () => [...document.querySelectorAll('dialog[open]')].filter(dialog => !['app-feedback-dialog', 'palette'].includes(dialog.id)).map(dialog => ({
  id: dialog.id, title: dialog.querySelector('h2')?.innerText.trim() || '',
  says: [...new Set([...dialog.querySelectorAll(SAID)].filter(node => node.checkVisibility()).map(node => node.innerText.trim()).filter(Boolean))]}));
