// Why an AI task cannot run now, and which AI to go back to (owner, 8 Dec 2026, point 5 of the AI switch): Apply and every AI task answer
// {needsAi, reason, previous}; preload.cjs holds that press and the window asks "Your AI isn't working yet: <reason>. [Stay and add key] [Switch back to <previous>]"
// (renderer/ai-needed-ask.js). Switch back runs the same press again. The previous AI is the last one that could run, kept in settings.aiPrevious by every switch.
import '../i18n/ai-switch.js';
import {t} from '../i18n/index.js';
import * as aiFree from './ai-free.js';
import {keyHealth} from './ai-key-health.js';

const KEYS = {api: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY'};
/** The AI in use as the window names it: 'free' (Built-in AI's token in the Anthropic slot), 'api', 'openai', 'cli', 'codex', or '' when none is chosen. */
export const inUse = settings => (aiFree.isOn(settings) ? 'free' : settings?.aiEngine || '');

/**
 * Can the AI in use run? -> '' when it can, else the reason in the person's words (lower case, no full stop; the window capitalises it).
 * refused: also count a key the provider refused (lib/ai-key-health.js). A press does not: Apply never stopped on that verdict, which can be stale (e2e #4569, 9 Dec 2026);
 * the AI to go back to does, so a refused key is never offered.
 */
export function aiReason(storage, {refused = false} = {}) {
  const settings = storage.settings(), engine = inUse(settings);
  if (!engine) return t('aiSwitch.reasonNone');
  if (engine === 'free') return storage.secret('ANTHROPIC_API_KEY') ? '' : t('aiSwitch.reasonNone');
  if (!KEYS[engine]) return '';   // Claude Code and Codex: their own check says it when a run starts (the window's chooser checks them)
  if (!storage.secret(KEYS[engine])) return t('aiSwitch.reasonKeyMissing');
  return refused && keyHealth(storage, engine).rejected ? t('aiSwitch.reasonKeyRejected') : '';
}

/**
 * The answer of an AI task that cannot start: null when the AI in use can run, else {ok: false, needsAi: true, reason, previous, error}.
 * previous: the AI to offer going back to ('' when there is none, or it is the one in use); error: the same words for a screen that only prints errors.
 */
export function aiNeed(storage) {
  const reason = aiReason(storage);
  if (!reason) return null;
  const kept = storage.settings().aiPrevious || '';
  const previous = kept && kept !== inUse(storage.settings()) ? kept : '';
  return {ok: false, needsAi: true, reason, previous, error: t('aiSwitch.notReady', {reason: reason.charAt(0).toUpperCase() + reason.slice(1)})};
}

/** Called by every switch BEFORE it changes the AI: keeps the AI in use as settings.aiPrevious when it could run, so "Switch back" has somewhere to go. */
export function keepPrevious(storage, next) {
  const now = inUse(storage.settings());
  if (now && now !== next && !aiReason(storage, {refused: true})) storage.saveSettings({aiPrevious: now});
}
