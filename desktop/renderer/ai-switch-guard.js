// The AI switch's guard (owner, 8 Dec 2026): why the AI in use cannot run, in plain words, and the one question asked when the person leaves the AI settings that way
// or presses an AI task: "Your AI isn't working yet: <reason>". Its buttons follow the cause (owner, 10 Dec 2026, "By cause"): [Switch back to <previous>], then the fix named
// for its AI ("Add Claude API key", "Change OpenAI API key", "Open Claude Code settings", "Choose your AI"), then [Try again] when the AI is set up but could not run
// (a plan to sign in to or pay, a refused key): "I paid my subscription, try again".
import '../i18n/ai-switch.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';

const KEY = {api: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY'};
const CLI_NAME = {cli: 'Claude Code', codex: 'Codex'};
// The key's name in the person's language (aiSwitch.claudeKey / aiSwitch.openaiKey).
export const keyName = engine => t(engine === 'openai' ? 'aiSwitch.openaiKey' : 'aiSwitch.claudeKey');
/**
 * engine: 'free' | 'api' | 'openai' | 'cli' | 'codex' | null; state: the window's state ({ownSecrets, secrets, aiKeyBad}); cliUsable: the CLI's last check (null: not known yet);
 * cliMissing: that check found no CLI on this computer.
 * -> {reason, fix, engine, retry} when it cannot run, or null. fix: 'add' | 'change' | 'cli' | 'choose' (the button that fixes it); retry: offer "Try again" (set up, but it could not run).
 * An unknown CLI state is never a problem: only a check that said no.
 */
export function aiProblem(engine, state = {}, cliUsable = null, cliMissing = false) {
  if (!engine) return {reason: t('aiSwitch.reasonNone'), fix: 'choose', engine: '', retry: false};
  if (KEY[engine]) {
    const own = (state.ownSecrets || state.secrets || {})[KEY[engine]];
    if (!own) return {reason: t('aiSwitch.reasonKeyMissing', {key: keyName(engine)}), fix: 'add', engine, retry: false};
    if (state.aiKeyBad === KEY[engine]) return {reason: t('aiSwitch.reasonKeyRejected', {key: keyName(engine)}), fix: 'change', engine, retry: true};
    return null;
  }
  if (CLI_NAME[engine] && cliUsable === false) {
    return {reason: t(cliMissing ? 'aiSwitch.reasonCliMissing' : 'aiSwitch.reasonCli', {name: CLI_NAME[engine]}), fix: 'cli', engine, retry: true};
  }
  return null;
}

/** The fix button's words for a problem from aiProblem (or lib/ai-needed.js). */
export const fixLabel = ({fix, engine}) => (fix === 'add' ? t('aiSwitch.addKey', {key: keyName(engine)}) : fix === 'change' ? t('aiSwitch.changeKey', {key: keyName(engine)})
  : fix === 'cli' ? t('aiSwitch.openCli', {name: CLI_NAME[engine] || engine}) : t('aiSwitch.chooseAi'));

let dialog = null;
/**
 * Asks the guard's question in a dialog. onFix() takes the person to the fix (the AI settings), onBack() switches back to `previous` (its name, '' for none),
 * onRetry() tries the same AI again (shown only when `retry`). -> the dialog (tests read it).
 */
export function askAiGuard({reason, fix = 'add', engine = 'api', retry = false, previous = '', onFix = () => {}, onBack = () => {}, onRetry = () => {}}) {
  dialog?.remove();
  dialog = el('dialog', 'panel-dialog ai-guard');
  const form = el('form');
  form.method = 'dialog';
  const foot = el('div', 'dialog-foot');
  const buttons = [previous && ['back', t('aiSwitch.switchBack', {name: previous})], ['fix', fixLabel({fix, engine})], retry && ['retry', t('aiSwitch.tryAgain')]].filter(Boolean);
  buttons.forEach(([value, label], i) => foot.append(Object.assign(el('button', i === buttons.length - 1 ? 'primary' : 'secondary', label), {value})));
  form.append(el('h2', '', t('aiSwitch.guardTitle')), el('p', 'dialog-lead', t('aiSwitch.guardLead', {reason: reason.charAt(0).toUpperCase() + reason.slice(1)})), foot);
  dialog.append(form);
  document.body.append(dialog);
  dialog.returnValue = '';
  dialog.onclose = () => ({back: onBack, retry: onRetry}[dialog.returnValue] || onFix)();   // Esc: like the fix (nothing switches, nothing runs again)
  for (const button of foot.querySelectorAll('button')) button.addEventListener('click', event => { event.preventDefault(); dialog.returnValue = button.value; dialog.close?.(); if (!dialog.close) dialog.onclose(); });
  dialog.showModal?.();
  return dialog;
}
