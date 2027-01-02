// A hidden-browser session's status words (sessions list, dock, nav badge, and the card's pill) from its own background state, not from a Chrome tab it never had. Guard: test/unit/renderer/background-status.test.js.

import '../i18n/screens-helpers.js';
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {sessionOutcome} from './outcome-tag.js';
import {pressedUnsure} from './ready-groups.js';

// Why (5 Nov 2026, owner: "we need to have a distinguish about what session and mode does it have?"; 19 Dec 2026, owner: rows show the outcome, never the mode's name): the row's one
// outlined chip says what will happen (renderer/outcome-tag.js); only its neighbouring status line says Needs you, avoiding two yellow status chips.
const HANDED = new Set(['needs_user_handoff', 'manual_submit_required']);

/** -> the session's outcome chip: {glyph, text, tone, title}, or null when a pressed Submit is unconfirmed (the row says to check it). */
export function sessionModeChip(item) {
  const tag = sessionOutcome(item, {unsure: !!item?.background && pressedUnsure(item.background)});
  return tag && {glyph: tag.glyph, text: tag.why ? `${tag.text} · ${tag.why}` : tag.text, tone: tag.tone, title: tag.help};
}

const WORDS = {
  queued: [t('helpers.queued'), 'neutral'], preflight: [t('helperState.filling'), 'info'], filling: [t('helperState.filling'), 'info'], ready_for_review: [t('helperState.readyReview'), 'warn'],
  needs_user_handoff: [t('helperState.needsYou'), 'warn'], manual_submit_required: [t('helperState.needsYou'), 'warn'], waiting_to_submit: [t('helperState.submittingSoon'), 'info'], submitting: [t('helperState.submitting'), 'info'],
  cloud: [t('helperState.inCloud'), 'info'],   // cs 4/4: handed to the cloud browser (lib/background-apply-cloud.js)
};

/**
 * `ready` / `fields` are the card's page facts (all required fields filled; filled of total): the same table, only more exact. `linkOff`: the app's own connection for the extension is closed (`formsOpen.linkOff`), the reason a queued job waits. -> [label, tone] for a session running in Jobadabra's browser while it is queued, filling, waiting on the person or submitting; null for a Chrome session and for a finished one (the usual words).
 * Why (2026-10-28, owner screenshots: Air France queued behind GLOCK said "Filling" and "Tab not found", GLOCK filling said "Can't reach form"): the Chrome-tab words (tab lost, form closed) were
 * applied to sessions that have no Chrome tab; the one background state owns these words.
 */
export function backgroundStatus(item, {ready = false, fields = null, linkOff = false} = {}) {
  const state = item?.background?.state, words = WORDS[state];
  if (!words) return null;
  if (state === 'cloud' && item.background.mode === 'fill') return [t('helperState.fillingServer'), 'info'];   // a run that only fills sends nothing (24 Dec 2026: it read "Sending from our cloud")
  if (state === 'queued' && linkOff) return [t('helperState.connectionOff'), 'warn'];   // the hidden browser's extension is told to start through the app's own socket: while it is closed the job cannot start, whatever turn it is
  // Why (owner's live test on 0.9.72, via coordinator 27, 19 Dec 2026): a job filled again read "Queued" with nothing else filling. It waits only for the hidden browser to claim it, so it is
  // starting; "Queued" is for a job behind the slots that are all taken (lib/background-apply-controller.js waitsForSlot).
  if (state === 'queued' && !item.background.waitsForSlot) return [t('pagesCommon.starting'), 'neutral'];
  if (state === 'waiting_to_submit' && item.background.answerCheck) return [t('pagesHeldForm.answerCheck'), 'warn'];   // nothing is sent while it lasts (lib/answer-check.js)
  if (state === 'waiting_to_submit' && item.background.sendHold) return [t('helperFlow.heldTitle'), 'info'];   // held after a move: never "Submitting soon"
  if (pressedUnsure(item.background)) return [t('pagesReadyTab.unsureTitle'), 'warn'];
  if (item.background.reason === 'filled_on_server' && HANDED.has(state)) return [t('helperState.readySubmit'), 'good'];   // our server filled it completely (lib/cloud-runs.js)
  if (state === 'ready_for_review' && ready) return [t('helperState.readySubmit'), 'good'];   // the card knows the page has no required field left; the list does not read the page
  if (fields?.of && (state === 'filling' || state === 'preflight')) return [t('helperState.fillingFields', {done: fields.done, total: fields.of}), 'info'];
  return [...words];
}
