// The hand-overs that leave something for the person to do on the form itself: an open required field, a check, a sign-in. Pure; read by the store (lib/background-apply-store.js manual) and by
// Ready to send (ready-groups.js wasReady), so the saved state and every screen follow one rule. Guard: test/unit/renderer/ready-groups.test.js.
const LEFT = new Set(['incomplete_or_uncertain', 'needs_user', 'page_changed_or_incomplete', 'sign_in_required', 'linkedin_signed_out', 'bot_check_unknown']);   // words-ok: our own hand-off reason ids, not page knowledge
/** `reason`: a hand-over's reason id -> whether the person has to do something on the form before it can be sent. */
export const leftForPerson = reason => LEFT.has(String(reason || '')) || String(reason || '').startsWith('captcha_');   // words-ok: our own hand-off reason ids, not page knowledge
