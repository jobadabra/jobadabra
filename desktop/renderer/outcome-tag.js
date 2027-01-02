// What will happen to a job, as one tag on its Jobs row and its Applying row: "Sends itself", "Waits for your Submit · captcha", "In your Chrome"; never the mode's name.
// Why (owner, 19 Dec 2026: "Yes, with these changes"; plan docs/superpowers/plans/2026-12-19-max-automation.md 2/3): "Full auto · you submit" named a mode that was not what happens.
// Pure: no window, no I/O. Guard: test/unit/renderer/outcome-tag.test.js.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {modeOfRead} from './apply-triage-mode.js';
import {BACKGROUND, lowerMode, maxOf, maxOfRead} from './max-automation.js';

// Why `can` (owner, 19 Dec 2026, on the render: "Ship, 'Can send itself' (Recommended)"): a Jobs row has no mode picked yet, so it only says what Full automation could do.
const TAGS = {can: {key: 'outcomeCanSend', tone: 'good', glyph: 'zap'}, auto: {key: 'outcomeSends', tone: 'good', glyph: 'zap'}, fill: {key: 'outcomeWaits', tone: 'info', glyph: 'layers'}, check: {key: 'outcomeChrome', tone: 'neutral', glyph: 'eye'}};
const tagOf = (mode, why = '') => {
  const {key, tone, glyph} = TAGS[mode];
  return {mode, tone, glyph, text: t(`helperState.${key}`), help: t(`helperState.${key}Help`), why: why && t(`helperState.${why}`)};
};

/** Why a job only waits for the person, from its form check: the catalog key of 'captcha' or 'sign-in', '' for anything else. */
const whyOfRead = read => (read?.captcha === true && read.why !== 'check' ? 'outcomeCaptcha' : read?.login === true ? 'outcomeSignIn' : '');   // words-ok: the read's own flags
/** The same from a run's hand-over reason (lib/background-apply-store.js manual). */
const whyOfReason = reason => (String(reason || '').startsWith('captcha_') ? 'outcomeCaptcha' : ['sign_in_required', 'linkedin_signed_out'].includes(reason) ? 'outcomeSignIn' : '');   // words-ok: our own hand-off reason ids

/**
 * A Jobs row's tag from its last form check: {mode, text, help, why, tone, glyph}, or null when the job was not checked or its check gives no way to apply (the row's own chip says those).
 * `picked` is the mode the row's Apply runs in now (apply-settings-model.js rowMode): in Standard the form opens in the person's Chrome, so the tag says that, as the button does.
 * `job` carries its automation limit (`maxAutomation`): a job kept at Background waits for the person even when this check looks clean.
 */
export function jobOutcome(read, job = null, picked = '') {
  if (!read) return null;
  const {mode: allowed} = modeOfRead(read);
  if (!TAGS[allowed]) return null;
  const mode = allowed === 'check' && maxOfRead(read) === BACKGROUND ? 'fill' : lowerMode(allowed, maxOf({job, read}));
  return tagOf(mode === 'auto' ? 'can' : mode === 'fill' && picked === 'check' ? 'check' : mode, whyOfRead(read));
}

// The states in which a run was handed to the person: it never sends itself any more, whatever mode it was queued with.
const HANDED = new Set(['needs_user_handoff', 'manual_submit_required']);
/**
 * An Applying row's tag from its session: the run's own mode, lowered once it was handed over. A session with no hidden-browser record is the person's Chrome.
 * null once Submit was pressed and nothing confirmed it (`unsure`): what happens next is the row's own "check if it was sent".
 */
export function sessionOutcome(item, {unsure = false} = {}) {
  const background = item?.background;
  if (!background) return tagOf('check');
  if (unsure) return null;
  return tagOf(background.mode === 'auto' && !HANDED.has(background.state) && background.maxAutomation !== BACKGROUND ? 'auto' : 'fill', whyOfReason(background.reason));
}
