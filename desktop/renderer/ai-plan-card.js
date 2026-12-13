// Draws one readiness state of the person's own AI plan (renderer/ai-plan-guide.js says it): an alert box with the title, one line of text, the numbered install steps with the official line
// (and Copy), and the buttons (one primary, the rest links). onAction(id) is the page's; copy(text) puts the install line on the clipboard.
// Why (2 Nov 2026, owner): "We should never show a raw error": this box is the only thing drawn for a missing, broken or signed-out CLI.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';
import {icon} from './icons.js';

const ICON = {good: 'check-circle', info: 'info', warn: 'info'};

/** m:ss for a count of seconds (the run card and its once-a-second update). */
export const clock = seconds => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
/**
 * The card while the person's own Install / Sign in runs: what runs (title), an indeterminate bar, the seconds since the press and Cancel. onCancel() ends the run.
 * No installer text is ever shown: only that it is running, for how long, and that it can be stopped.
 */
export function progressCard({title, text = '', seconds = 0, onCancel = () => {}}) {
  const box = el('div', 'alert tone-info engine-guide engine-progress');
  box.dataset.state = 'running';
  const body = el('div');
  const bar = el('div', 'engine-bar');
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', title);
  const timer = el('p', 'muted small', clock(seconds));
  timer.dataset.seconds = '';
  body.append(el('b', '', title), ...(text ? [el('p', '', text)] : []), bar, timer);
  const cancel = Object.assign(el('button', 'secondary', t('helpers.cancel')), {type: 'button'});
  cancel.dataset.action = 'cancel';
  cancel.addEventListener('click', () => onCancel());
  const actions = el('div', 'engine-actions');
  actions.append(cancel);
  body.append(actions);
  box.append(icon('info'), body);
  return box;
}

/** Draw one readiness guide (renderer/ai-plan-guide.js `guide`) as a card: title, text, numbered steps, command with Copy, buttons that call onAction(id); returns the element. */
export function planCard(g, {onAction = () => {}, copy = text => navigator.clipboard?.writeText(text), busy = ''} = {}) {
  const box = el('div', `alert tone-${g.tone} engine-guide`);
  box.dataset.state = g.state;
  const body = el('div');
  body.append(el('b', '', g.title));
  if (g.text) body.append(el('p', '', g.text));
  body.append(...stepsAndCommand(g, copy));
  if (g.points?.length) {   // the permission card: what the line changes (renderer/ai-plan-guide.js consent)
    const list = el('ul', 'engine-points');
    g.points.forEach(point => list.append(el('li', '', point)));
    body.append(list);
  }
  if (g.after) body.append(el('p', 'muted small', g.after));
  const actions = el('div', 'engine-actions');
  for (const action of g.actions) {
    const button = Object.assign(el('button', action.primary ? 'primary' : 'secondary', busy === action.id ? `${action.label}…` : action.label), {type: 'button', disabled: !!busy});
    button.dataset.action = action.id;
    button.addEventListener('click', () => onAction(action.id));
    actions.append(button);
  }
  if (g.actions.length) body.append(actions);
  if (g.more?.actions?.length || g.more?.steps?.length) body.append(moreFold(g.more, {onAction, copy, busy}));
  box.append(icon(ICON[g.tone] || 'info'), body);
  return box;
}

/** The numbered steps and the command line with Copy, for a card or its fold; [] when it has neither. */
function stepsAndCommand(g, copy) {
  const parts = [];
  if (g.steps?.length) {
    const list = el('ol', 'engine-steps');
    g.steps.forEach(step => list.append(el('li', '', step)));
    parts.push(list);
  }
  if (g.command) {
    if (g.label) parts.push(el('p', '', g.label));
    const line = el('div', 'engine-command');
    const copyButton = Object.assign(el('button', 'secondary', t('helpers.copy')), {type: 'button'});
    copyButton.addEventListener('click', () => { copy(g.command); copyButton.textContent = t('helpers.copiedPlain'); });
    line.append(el('code', '', g.command), copyButton);
    parts.push(line);
  }
  return parts;
}

/** "Other options": a closed fold under the card's one button (owner, 3 Dec 2026: as few buttons as possible); its buttons are the usual secondary ones, seen only once it is opened. */
function moreFold(more, {onAction, copy, busy}) {
  const fold = el('details', 'plain engine-more');   // plain: no box inside the card (style.css details.plain)
  fold.append(el('summary', 'muted small', t('helpers.otherOptions')), ...stepsAndCommand(more, copy));
  const links = el('div', 'engine-more-actions');
  for (const action of more.actions || []) {
    const link = Object.assign(el('button', 'secondary', action.label), {type: 'button', disabled: !!busy});
    link.dataset.action = action.id;
    link.addEventListener('click', () => onAction(action.id));
    links.append(link);
  }
  if (more.actions?.length) fold.append(links);
  return fold;
}
