// The AI switch's guard (owner, 8 Dec 2026): why the AI in use cannot run, in plain words, and the one question asked when the person leaves the AI settings that way:
// "Your AI isn't working yet: <reason>. [Stay and add key] [Switch back to <previous>]". Point 5 (Apply and other AI tasks) asks the same question.
import '../i18n/ai-switch.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';

const KEY = {api: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY'};
/**
 * engine: 'free' | 'api' | 'openai' | 'cli' | 'codex' | null; state: the window's state ({ownSecrets, secrets, aiKeyBad}); cliUsable: the CLI's last check (null: not known yet).
 * -> {reason, fix} when it cannot run (fix: 'key' or 'cli', what "Stay" leads to), or null. An unknown CLI state is never a problem: only a check that said no.
 */
export function aiProblem(engine, state = {}, cliUsable = null) {
  if (!engine) return {reason: t('aiSwitch.reasonNone'), fix: 'key'};
  if (KEY[engine]) {
    const own = (state.ownSecrets || state.secrets || {})[KEY[engine]];
    if (!own) return {reason: t('aiSwitch.reasonKeyMissing'), fix: 'key'};
    if (state.aiKeyBad === KEY[engine]) return {reason: t('aiSwitch.reasonKeyRejected'), fix: 'key'};
    return null;
  }
  if ((engine === 'cli' || engine === 'codex') && cliUsable === false) return {reason: t('aiSwitch.reasonCli', {name: engine === 'cli' ? 'Claude Code' : 'Codex'}), fix: 'cli'};
  return null;
}

let dialog = null;
/** Asks the guard's question in a dialog: onStay() keeps the person here, onBack() switches back to `previous` (its name). -> the dialog (tests read it). */
export function askAiGuard({reason, fix = 'key', previous = '', onStay = () => {}, onBack = () => {}}) {
  dialog?.remove();
  dialog = el('dialog', 'panel-dialog ai-guard');
  const form = el('form');
  form.method = 'dialog';
  const foot = el('div', 'dialog-foot');
  const stay = Object.assign(el('button', previous ? 'secondary' : 'primary', fix === 'key' ? t('aiSwitch.stayKey') : t('aiSwitch.stayFix')), {value: 'stay'});
  foot.append(stay);
  if (previous) foot.append(Object.assign(el('button', 'primary', t('aiSwitch.switchBack', {name: previous})), {value: 'back'}));
  form.append(el('h2', '', t('aiSwitch.guardTitle')), el('p', 'dialog-lead', t('aiSwitch.guardLead', {reason: reason.charAt(0).toUpperCase() + reason.slice(1)})), foot);
  dialog.append(form);
  document.body.append(dialog);
  dialog.returnValue = '';
  dialog.onclose = () => (dialog.returnValue === 'back' ? onBack() : onStay());
  for (const button of foot.querySelectorAll('button')) button.addEventListener('click', event => { event.preventDefault(); dialog.returnValue = button.value; dialog.close?.(); if (!dialog.close) dialog.onclose(); });
  dialog.showModal?.();
  return dialog;
}
