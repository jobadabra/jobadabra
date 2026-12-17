// Applying as a pipeline (owner, 17 Dec 2026: "different tabs … kind of a pipeline. The ones that needs my action should be a separate column/tab"; "make it clear for the
// users which is working by itself, which is applied, which needs his action"): every application is in exactly one stage, read from the state the list already shows.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {dockBucket, isSubmitted, sessionState} from './session-state.js';
import {filledAhead, pressedUnsure} from './ready-groups.js';

/** The stages in their order: the app at work, the person's turn, filled ahead and waiting to go, sent. Each has its own name, icon and tone (owner via 27, 17 Dec 2026). */
export const STAGES = [
  {name: 'filling', icon: 'pulse', tone: 'info'},
  {name: 'needs', icon: 'bell', tone: 'warn'},
  {name: 'ready', icon: 'send', tone: 'neutral'},
  {name: 'sent', icon: 'check-circle', tone: 'good'},
];
/**
 * Which stage a session of the Applying list is in: 'ready' (filled ahead, only Submit left: Ready to send's own row), 'filling' (the app works or waits its turn: nothing for the person), 'needs' (the person acts: a question, a review, a
 * hand-over, a sign-in, a closed form tab, a Stop, a form ready for Submit, a Submit pressed and not confirmed) or 'sent' (submitted). Never null: an ended session left in the
 * list is the person's to restart or close, so it is in 'needs'.
 * @param {object} item a session of the list
 * @param {(item: object) => boolean} gone whether the item's Chrome tab was closed
 * @param {boolean} formReady whether its form is judged ready to submit
 * @returns {'filling'|'needs'|'ready'|'sent'}
 */
export function pipelineStage(item, gone = () => false, formReady = false) {
  if (pressedUnsure(item?.background)) return 'needs';   // "Did you send this application?" is the person's answer
  if (isSubmitted(item) || item?.background?.state === 'receipt_confirmed') return 'sent';
  if (filledAhead(item?.background)) return 'ready';
  if (item?.background?.state === 'queued') return 'filling';   // waits its turn in the batch: still the app's
  const bucket = dockBucket(item, gone);
  if (bucket === 'active' && sessionState(item, formReady)[1] !== 'good') return 'filling';   // green = ready to submit: the person's press
  return 'needs';
}
/** The row's one line that says who acts next (owner via 27: "Working on it — nothing to do", "Your turn: <action>"); `label` is the row's state words (sessionLabel). */
export const nextLine = (stage, label) => stage === 'filling' ? t('pagesPipeline.working', {state: label}) : t('pagesPipeline.yourTurn', {action: label});
/** How many are in each stage of a list of sessions: {filling, needs, ready, sent}. */
export function stageCounts(items, gone = () => false, formReady = () => false) {
  const count = {filling: 0, needs: 0, ready: 0, sent: 0};
  for (const item of items || []) count[pipelineStage(item, gone, formReady(item))]++;
  return count;
}
