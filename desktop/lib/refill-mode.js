// The mode a held background application is filled again in: its own, or Background when its form showed a check or it has no confirmation. Pure; asked by the press (lib/fill-again.js), for what it says, and
// by the store on the run it has just loaded (background-apply-store.js carryOn), which decides. Why (fa, 21 Dec 2026, A60): the press may go by the state in memory, and one older than the store must
// never bring a form that stopped at a bot check back in Full automation. Guard: test/unit/main/fill-again.test.js, continue-application.test.js.
import {BACKGROUND, maxOfReason} from '../renderer/max-automation.js';

// The judge's bot check has no limit of its own in the store, so its held reason is read here; a captcha or a sign-in wall is the job's own limit (renderer/max-automation.js).
const BOT_CHECK = 'bot_check_unknown';   // words-ok: our own hand-off reason id
const asksCheck = reason => String(reason || '').startsWith('captcha_') || reason === BOT_CHECK;   // words-ok: our own hand-off reason ids, not page knowledge
/**
 * Pure: the mode a job is filled again in, and why it is Background when it was Full automation: {mode, capped: '' | 'captcha' | 'limit' | 'unconfirmed'}.
 * 'captcha': its form asked a captcha or a bot check; 'limit': the job is kept at Background (`maxAutomation`) and the held reason does not say why; 'unconfirmed': no confirmation stamp.
 */
export function refillMode(kept) {
  if (kept?.mode !== 'auto') return {mode: 'fill', capped: ''};
  if (asksCheck(kept.reason)) return {mode: 'fill', capped: 'captcha'};   // words-ok: our own hand-off reason ids, not page knowledge
  if (kept.maxAutomation === BACKGROUND || maxOfReason(kept.reason) === BACKGROUND) return {mode: 'fill', capped: 'limit'};
  if (!kept.autoConfirmedAt) return {mode: 'fill', capped: 'unconfirmed'};
  return {mode: 'auto', capped: ''};
}
