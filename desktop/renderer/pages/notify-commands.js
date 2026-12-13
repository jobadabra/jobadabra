import {finalText} from '../final-pages-copy.js';
// ⌘K for the notification offer: set it up, and send the confirm mail again. They exist only while the Suggestions card would be drawn (renderer/notify-words.js offerCard).
// The state and the two actions are handed in by pages/focus-suggestions.js, which owns the card and already opens Settings and shows toasts: this module imports no page, so the palette
// (pages/nav.js) adds no import cycle (the arch gate counts them: #3011). `add` is the palette's (group, label, hint, keywords, run). Guard: test/unit/renderer/notify-commands.test.js.
import '../../i18n/screens-pages.js';
import '../../i18n/screens.js';
import {t} from '../../i18n/index.js';
import {offerCard, toConfirm} from '../notify-words.js';

let state = null, actions = {open: () => {}, resend: () => {}, code: () => {}, confirm: () => {}};
/** Remembers notifyState's answer for the palette (called when the card's state is read). */
export const setNotifyState = value => { state = value; };
/** The card's own two actions: `open` shows Settings → Notifications, `resend` sends the confirm mail again and says the result, `code` shows Settings → Notifications and e-mails a new code for an address another install uses (lib/email-join.js), `confirm` opens the pop-up that waits for the confirmation (pages/confirm-email.js). */
export const setNotifyActions = value => { actions = value; };

/** Shows Settings → Notifications (the card's own action), for the pop-ups' "Use Telegram" and "Open Notifications". */
export const openNotifications = () => actions.open();

/** Adds the palette commands for the current state (none while a channel works or the state is unread). */
export function addNotifyCommands(add) {
  if (state?.join) add(t('pagesCommon.settings'), t('screenStaticAutomation.notifyCodeAgain'), t('helperState.notifyJoin', {email: state.join}), 'code verify address e-mail email inbox new resend', () => actions.code());
  if (toConfirm(state)) add(t('pagesCommon.settings'), t('helperState.confirmTitle'), toConfirm(state).email, 'confirm confirmation verify link code e-mail email address', () => actions.confirm());
  const card = offerCard(state);
  if (!card) return;
  add(t('pagesCommon.settings'), finalText('notifyOffer'), t('pagesExtraLabels.emailTelegram'), 'notify notification email e-mail telegram message reminder alert tell me', () => actions.open());
  if (card.resend) add(t('pagesCommon.settings'), t('pagesExtraLabels.resendConfirm'), finalText('notifyConfirmHint'), 'resend confirm confirmation link e-mail email inbox verify', () => actions.resend());
}
