// After the code for an address another computer uses (pages/confirm-email.js, notify-settings.js): this computer changed its account, so Always on went off here (lib/email-join.js) and is turned on again the usual way.
// That way asks first when the account already holds another computer's profile. Nothing there: it is on again with no question.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {turnOnAsked} from '../cloud-consent-ask.js';
import {settingRefused} from '../setting-save.js';

/** `joined`: notifyJoin's answer. */
export async function turnOnAfterJoin(joined, {turnOn = turnOnAsked} = {}) {
  if (!joined?.turnOnAgain) return;
  const done = await turnOn({}).catch(error => ({ok: false, error: error.message}));
  if (!done.ok && !done.cancelled) settingRefused(done.error || t('pagesPlans.turnOnFailed'), {target: {card: 'hosted'}});
  window.dispatchEvent(new Event(done.ok ? 'always-on-turned-on' : 'hosted-changed'));
}
