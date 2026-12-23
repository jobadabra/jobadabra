// One run's row in Run history's list: what came of it first, then which task it was, its time and how it ended (owner, 23 Dec 2026: rows that all said "Application preparation" told nothing).
// Moved out of pages/activity-render.js, which passes the row's actions. Guarded by the tests that read the activity-*.js sources (desktop/test/activity-source.js) and test/unit/renderer/activity-row.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill, tag} from '../components.js';
import {icon} from '../icons.js';
import {runTime} from '../run-list.js';
import {runPill, runWarned} from '../run-status.js';

// An inline link in the row (a button in a button is not allowed): "Remove" on a queued row, "GitHub ↗" on a run there.
function rowLink(words, className, role, title, go) {
  const link = el('span', className, words);
  Object.assign(link, {title, tabIndex: 0});
  link.setAttribute('role', role);
  const press = event => { event.preventDefault(); event.stopPropagation(); go(); };
  link.addEventListener('click', press);
  link.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') press(event); });
  return link;
}

/**
 * One row. `words`: its two lines ({what, task, where}, activity-basics.js rowWords); `iconName`: its icon; `kindName`: its task's plain name; `mine`: you started it; `current`: the panel shows it;
 * `open(run)` shows it, `remove(run)` takes a queued one out of the queue. All passed in: this file only draws, so it joins no import cycle.
 */
export function runRow(run, {words: {what, task, where}, iconName, kindName, mine, current, open, remove}) {
  const button = Object.assign(document.createElement('button'), {type: 'button', className: 'recent-row'});
  button.classList.toggle('current', current);
  // Its warnings: from the log (a run on this Mac), else the row's Status in Notion (a GitHub run: no log until opened).
  button.dataset.state = runWarned(run) ? 'warn' : run.live ? 'busy' : run.waiting ? 'queued' : run.ok && !run.off ? 'ok' : 'error';
  const status = runPill(run);
  const words = el('span', 'run-words'), first = el('b', 'run-what', what), second = el('span', 'muted run-task');
  first.title = what;
  second.append(el('span', 'run-kind', task), where ? ` · ${where}` : '');
  if (mine) second.append(' ', tag(t('pagesExtraCommon.byYouTitle'), {title: t('pagesActivityMore.youStarted')}));
  words.append(first, second);
  // No cost and no live log here: the list is for finding a run and seeing its state; the log and the cost are in the detail pane.
  const when = el('span', 'run-time', run.live || run.waiting ? '' : runTime(run));
  if (run.live && run.where === 'github' && run.url) when.replaceChildren(rowLink('GitHub ↗', 'run-github', 'link', t('pagesActivityMore.openGithub'), () => window.pilot.openExternal(run.url)));
  // A queued task can be taken out of the queue before it starts (owner, 7 Oct 2026).
  if (run.waiting && run.id) when.replaceChildren(rowLink(t('pagesCommon.remove'), 'run-link', 'button', t('pagesDynamicActivity.m21', {"name": kindName}), () => remove(run)));
  button.append(el('span', `run-icon tone-${status[1]}`, icon(iconName)), words, when, pill(...status));
  button.addEventListener('click', () => open(run));
  return button;
}
