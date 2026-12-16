// The AI switch's guard (owner, 8 Dec 2026): why the AI in use cannot run, in plain words, and the one question asked when the person leaves the AI settings that way
// or presses an AI task: "Your AI isn't working yet: <reason>". Simpler buttons (owner, 11 Dec 2026: "just redirect the user to Settings and let him test there the
// connections and make sure when he leaves the page, he has a working configuration" · "suggest to fallback to Built-in AI"): an AI task asks one [Fix in Settings];
// leaving the AI settings asks [Stay and fix] or [Use Built-in AI].
import '../i18n/ai-switch.js';
import '../i18n/ai-engines.js';
import {t} from '../i18n/index.js';
import {ENGINE, isKeyEngine} from './ai-engines.js';
import {el} from './components.js';

// The key's name in the person's language (aiSwitch.claudeKey, aiEngines.geminiKey, …).
export const keyName = engine => t(ENGINE[isKeyEngine(engine) ? engine : 'api'].name);
/**
 * engine: 'free', an id of ai-engines.js ENGINE, or null; state: the window's state ({ownSecrets, secrets, aiKeyBad, aiKeyWhy: 'refused' | 'credits'}); cliUsable: the CLI's last check (null: not known yet);
 * cliMissing: that check found no CLI on this computer.
 * -> {reason, fix, engine, retry} when it cannot run, or null. fix: 'add' | 'change' | 'cli' | 'choose' (the button that fixes it); retry: offer "Try again" (set up, but it could not run).
 * An unknown CLI state is never a problem: only a check that said no.
 */
export function aiProblem(engine, state = {}, cliUsable = null, cliMissing = false) {
  if (!engine) return {reason: t('aiSwitch.reasonNone'), fix: 'choose', engine: '', retry: false};
  const {key, program} = ENGINE[engine] || {};
  if (key) {
    const own = (state.ownSecrets || state.secrets || {})[key];
    if (!own) return {reason: t('aiSwitch.reasonKeyMissing', {key: keyName(engine)}), fix: 'add', engine, retry: false};
    if (state.aiKeyBad === key) return {reason: t(state.aiKeyWhy === 'credits' ? 'aiSwitch.reasonKeyNoCredits' : 'aiSwitch.reasonKeyRejected', {key: keyName(engine)}), fix: 'change', engine, retry: true};
    return null;
  }
  if (program && cliUsable === false) {
    return {reason: t(cliMissing ? 'aiSwitch.reasonCliMissing' : 'aiSwitch.reasonCli', {name: program}), fix: 'cli', engine, retry: true};
  }
  return null;
}

let dialog = null;
/**
 * Asks the guard's question in a dialog. where: 'task' (an AI task outside Settings: one button, Fix in Settings -> onFix opens them) or 'settings' (leaving the AI settings
 * or the setup's AI step: Stay and fix -> onFix; Use <builtIn> -> onBuiltIn, shown unless builtIn is '', the AI in use being Built-in AI already). Esc is like the fix.
 * -> the dialog (tests read it).
 */
export function askAiGuard({reason, where = 'task', builtIn = '', retry = false, onFix = () => {}, onBuiltIn = () => {}, onRetry = () => {}}) {
  dialog?.remove();
  dialog = el('dialog', 'panel-dialog ai-guard');
  dialog.id = 'ai-switch-guard';   // its name in the pop-up counts (popup-events.js)
  const form = el('form');
  form.method = 'dialog';
  const foot = el('div', 'dialog-foot');
  // 'stopped' (owner, 17 Dec 2026: "always, no matter where we are in the app/process ... pop up this problem"): an AI call stopped, on whatever screen is open.
  const buttons = where === 'stopped' ? [['retry', t('aiSwitch.tryAgain')], builtIn && ['builtin', t('aiSwitch.useBuiltIn', {name: builtIn})], ['fix', t('aiSwitch.fixInSettings')]].filter(Boolean)
    : where === 'task' ? [...(retry ? [['retry', t('aiSwitch.tryAgain')]] : []), ['fix', t('aiSwitch.fixInSettings')]] : [['fix', t('aiSwitch.stayAndFix')], builtIn && ['builtin', t('aiSwitch.useBuiltIn', {name: builtIn})]].filter(Boolean);
  buttons.forEach(([value, label], i) => foot.append(Object.assign(el('button', i === buttons.length - 1 ? 'primary' : 'secondary', label), {value})));
  const lead = t('aiSwitch.guardLead', {reason: reason.charAt(0).toUpperCase() + reason.slice(1)});
  form.append(el('h2', '', t(where === 'stopped' ? 'aiSwitch.stoppedTitle' : 'aiSwitch.guardTitle')), el('p', 'dialog-lead', lead), ...(where === 'stopped' ? [el('p', 'dialog-lead', t('aiSwitch.stoppedFix'))] : []), foot);
  dialog.append(form);
  document.body.append(dialog);
  dialog.returnValue = '';
  dialog.onclose = () => ({builtin: onBuiltIn, retry: onRetry}[dialog.returnValue] || onFix)();   // Esc: like the fix (nothing switches)
  for (const button of foot.querySelectorAll('button')) button.addEventListener('click', event => { event.preventDefault(); dialog.returnValue = button.value; dialog.close?.(); if (!dialog.close) dialog.onclose(); });
  dialog.showModal?.();
  return dialog;
}
