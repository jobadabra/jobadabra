// The app's own pop-up for a question (owner, 13 Dec 2026, pictures approved): the one look for what was a system box or the browser's confirm(). Pages call confirmPopup(); the app's questions come over
// the 'ownPopup' channel (lib/own-popup-handlers.js). Escape and × answer the cancel button; Enter presses the default one, which is Cancel for anything that deletes.
// Guard: test/unit/renderer/own-popup.test.js (no page calls confirm()), integration/app/screen-own-popup.test.js (in the real window).
import {t} from '../i18n/own-popup.js';
import {el} from './components.js';
import {icon} from './icons.js';
import {wordsOf} from './own-popup-words.js';

const GLYPHS = {warning: 'alert', question: 'info', info: 'info', none: 'info'};
let count = 0;

/** The words of a toast that name its step ("Undo ›", "Open ›"): only a press on them runs it (owner, 14 Dec 2026). Looks like a line of text, works with the keyboard. */
export function toastStep(toast, label, run) {
  const node = Object.assign(document.createElement('button'), {type: 'button', className: 'toast-next', textContent: `${label} ›`});
  node.addEventListener('click', event => { event.stopPropagation(); toast.remove(); run(); });
  return node;
}

/** Every toast goes by itself (owner, 14 Dec 2026: "Since now we have a notification tab... the toast notifications can disappear automatically"): what it said stays behind the bell. The pointer or the keyboard on it stops its clock, and so does waiting behind a side panel with no room beside it (toast-place.js). */
export function goesByItself(toast, ms) {
  let left = ms, since = 0, timer = null;
  const hold = () => { if (!timer) return; clearTimeout(timer); timer = null; left -= Date.now() - since; };
  const run = () => { if (timer) return; since = Date.now(); timer = setTimeout(() => toast.remove(), Math.max(left, 0)); };
  for (const type of ['pointerenter', 'focusin', 'toast-wait']) toast.addEventListener(type, hold);
  for (const type of ['pointerleave', 'focusout', 'toast-show']) toast.addEventListener(type, run);
  if (!toast.parentElement?.classList?.contains('toasts-waiting')) run();   // shown behind a full-width panel: its clock starts when it shows
}

/** The × every toast has: closes it without opening what it is about. */
export function closeToast(toast) {
  const node = Object.assign(document.createElement('button'), {type: 'button', className: 'icon-button toast-close', title: t('ownPopup.close')});
  node.setAttribute('aria-label', t('ownPopup.close'));
  node.append(icon('close'));
  node.addEventListener('click', event => { event.stopPropagation(); toast.remove(); });
  return node;
}

/** One pop-up: {title, text, buttons, defaultId, cancelId, closeId, type, danger, glyph}; closeId: what × and Escape answer when that is none of the buttons (else the cancel button). -> {answer: a promise of the pressed button's number, close(), update({title, text}): new words, same buttons}. */
/** `popup`: its stable name in the pop-up counts (renderer/popup-events.js), required by test/guards/rules/popup-ids.test.js; its buttons are named yes, cancel or choice-<n>. */
export function openPopup({title, text = '', buttons, defaultId = 0, cancelId = buttons.length - 1, closeId = cancelId, type = '', danger = false, glyph = '', stay = false, popup = ''}) {
  const dialog = el('dialog', 'save-dialog panel-dialog own-popup'), name = el('h2', '', title), shut = el('button', 'icon-button');
  name.id = `own-popup-${++count}`; dialog.setAttribute('aria-labelledby', name.id); dialog.dataset.popup = popup || 'own-popup';
  let settle;
  const answer = new Promise(resolve => { settle = resolve; });
  const end = said => { if (dialog.open) dialog.close(); dialog.remove(); settle(said); };
  Object.assign(shut, {type: 'button', title: t('ownPopup.close')}); shut.setAttribute('aria-label', t('ownPopup.close')); shut.append(icon('close')); shut.dataset.close = ''; shut.addEventListener('click', () => end(closeId));
  const head = el('div', 'dialog-head'), mark = el('span', 'dialog-icon'), foot = el('div', 'dialog-foot');
  mark.append(icon(glyph || GLYPHS[type] || 'info')); head.append(mark, name, shut);
  const main = defaultId === cancelId && !stay && buttons.length > 1 ? buttons.findIndex((_, i) => i !== cancelId) : defaultId;   // the action, also when Enter is Cancel; `stay`: staying is what we suggest (a quit), so that button stands out
  const order = [cancelId, ...buttons.keys()].filter((i, at, all) => i !== main && all.indexOf(i) === at).concat(main);
  const nodes = new Map(order.map(i => {
    const node = el('button', i !== main ? 'secondary' : danger ? 'danger-outline' : 'primary', buttons[i]);
    node.type = 'button'; node.dataset.answer = i; node.dataset.action = i === cancelId ? 'cancel' : i === main ? 'yes' : `choice-${i}`; node.addEventListener('click', () => end(i));
    return [i, node];
  }));
  foot.append(...nodes.values());
  const linesOf = said => said.split(/\n+/).filter(Boolean).map(line => el('p', 'dialog-lead', line));
  let lines = linesOf(text);
  dialog.append(head, ...lines, foot);
  dialog.addEventListener('cancel', event => { event.preventDefault(); end(closeId); });
  document.body.append(dialog);
  dialog.showModal();
  nodes.get(defaultId)?.focus();
  const update = next => { name.textContent = next.title; for (const line of lines) line.remove(); lines = linesOf(next.text); head.after(...lines); };   // the buttons and the focus stay as they are
  return {answer, close: () => end(closeId), update};
}

/** A page's yes/no question, what confirm() was. `yes` names the action; danger (it deletes): red, and Enter is Cancel. -> true when the person pressed it. */
export async function confirmPopup(question, yes, {danger = false, popup = ''} = {}) {
  const {answer} = openPopup({...wordsOf(question), buttons: [yes, t('ownPopup.cancel')], cancelId: 1, defaultId: danger ? 1 : 0, danger, glyph: danger ? 'alert' : '', popup});
  return await answer === 0;
}

/** Listens for the app's questions (lib/own-popup-handlers.js): says when one is drawn, and what was pressed. `actions`: what the first button does in this window, by the name the app gives as `then`. */
export function init(actions = {}, pilot = window.pilot) {
  const open = new Map();
  pilot.onOwnPopup?.(({id, close, update, then, ...view}) => {
    if (close) { open.get(id)?.close(); return; }
    if (update) { open.get(id)?.update(update); return; }
    const shown = openPopup(view);
    open.set(id, shown);
    pilot.ownPopup({id, said: 'drawn'});
    shown.answer.then(said => { open.delete(id); pilot.ownPopup({id, said}); if (said === 0) actions[then]?.(); });
  });
}
