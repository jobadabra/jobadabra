// The dialog that offers Always on at a moment it matters (lib/always-on-moments.js; spec docs/superpowers/specs/2026-11-02-always-on-moments-design.md): the first search that found jobs (owner, 13 Dec 2026: an e-mail field and one button
// that turns on Always on and the e-mails), and a scheduled check that did not run because the Mac was asleep or off. Shown once per moment (the app records it when it opens); the card on Focus and Jobs stays whatever is answered here.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {$} from './core.js';
import {NO_PLACE} from '../targets.js';
import {bindHostedOffer, canOffer, turnedOnText} from '../hosted-suggestion.js';
import {turnOnAsked} from '../cloud-consent-ask.js';
import {emailField} from '../hosted-step-parts.js';
import {firstWords, missedWords, updateWords} from '../hosted-words.js';
import {jobCounts} from '../jobs-view.js';
import {el} from '../components.js';
import {slot} from '../popup-slot.js';
import {toastMessage} from './startup.js';

const RETRY_MS = 20 * 1000, RETRIES = 5, FIRST_MS = 3000;

// The first search's question: its words, or null while there are no jobs to speak of (it then waits for the next search or start).
async function firstOffer(moment) {
  const jobs = await window.pilot.jobs();
  const count = jobCounts(jobs).total;
  return count ? firstWords({count, latest: moment.latest}) : null;
}

// "We e-mail them to alex@… · change": the known address in one line; "change" swaps it for the small field.
function addressLine(email, change) {
  const line = el('p', 'muted small hosted-moment-to', `${t('helperMore.hostedOfferTo', {email})} · `);
  const link = Object.assign(el('a', '', t('helperMore.hostedOfferChange')), {href: '#'});
  link.addEventListener('click', event => { event.preventDefault(); change(); });
  line.append(link);
  return line;
}
// One small field, no label line or helper under it (its name is read out by screen readers).
function smallEmailField() {
  const input = Object.assign(document.createElement('input'), {type: 'email', id: 'hosted-moment-email', placeholder: t('helperMore.hostedOfferEmail'), autocomplete: 'email'});
  input.setAttribute('aria-label', t('helperMore.hostedEmailQuestion'));
  return el('div', 'step-field', input);
}

/**
 * Fills the dialog for one moment: its words, and the address line or field. The first-search and update questions are light (owner, 15 Dec 2026: "a pop-up after the person's first search",
 * "as easy/smooth/quick as possible"): the address in one line with "change" (or one small field when there is none) and one line saying what Turn on agrees to; that press is the yes, so no
 * second dialog. The missed check keeps its full field and its own ask. draft: the typed address, kept while the dialog is redrawn.
 */
export function fill({moment, words, email = '', draft = {}, dialog = $('hosted-moment-dialog')}) {
  $('hosted-moment-title').textContent = words.title;
  $('hosted-moment-text').textContent = words.body;
  const go = $('hosted-moment-go'), body = $('hosted-moment-body'), light = moment.moment === 'first' || moment.moment === 'update';
  const onSuccess = async sentTo => {
    dialog.close();
    toastMessage(t('pagesFocusReports.alwaysOn'), await turnedOnText(sentTo), NO_PLACE.itself, 'good');
    window.dispatchEvent(new Event('hosted-changed'));
    window.dispatchEvent(new Event('always-on-turned-on'));   // the one question about what it opened (pages/always-on-confirm.js)
  };
  const bind = known => {
    body.replaceChildren();
    if (light && known) body.append(addressLine(known, () => bind('')));
    go.onclick = bindHostedOffer({body, button: go, email: known, draft, onSuccess,
      emailField: () => (light ? smallEmailField() : emailField('hosted-moment-email')),
      turnOn: light ? given => turnOnAsked(given, {ask: async () => true}) : turnOnAsked});
    body.append(...(words.lines || []).map(line => el('p', 'muted small', line)));
  };
  bind(email);
}

/** Binds the dialog once at start: asks the main process for a moment 3 s after load and again on wake; shows it only when Always on can be offered (canOffer) and is off. Returns nothing; a failed read shows nothing. */
export function init() {
  const dialog = $('hosted-moment-dialog');
  if (!dialog) return;
  const draft = {};
  // Opens when the window is quiet: another dialog open (a wizard step, a confirmation) means try again shortly, a few times.
  async function ask(tries = RETRIES, pressed = false) {
    if (dialog.open) return;
    const [moment, hosted] = await Promise.all([window.pilot.hostedMoment(), window.pilot.hostedState()]).catch(() => []);
    if (!moment || !hosted || !canOffer(hosted) || hosted.on) return;
    if (document.querySelector('dialog[open]')) { if (tries > 0) setTimeout(() => ask(tries - 1, pressed), RETRY_MS); return; }
    // One connection pop-up per app open (renderer/popup-slot.js): this one waits its turn; "shown once" is written only when it really opens.
    const first = moment.moment === 'first', words = first ? await firstOffer(moment).catch(() => null) : moment.moment === 'update' ? updateWords() : missedWords(moment.at);
    if (!words) return;
    // Why (14 Dec 2026): the first search's question continues the person's own Find jobs press, so a hint shown earlier that day does not push it to tomorrow; at a later start it waits its turn like the others.
    const show = first && pressed ? slot.follow : slot.offer;
    show({id: `always-on-${moment.moment}`, rank: first ? 2 : 1, open: async () => {
      if (dialog.open || document.querySelector('dialog[open]') || !$('wizard').hidden) return false;
      if (first && !await window.pilot.hostedMoment()) return true;   // turned on elsewhere while this waited: nothing left to ask
      fill({moment, words, email: hosted.email || hosted.shared || '', draft, dialog});
      await window.pilot.hostedMomentShown(moment.moment);   // once: recorded as it opens, so Escape or Not now never brings it back
      dialog.showModal();
      return true;
    }});
  }
  $('hosted-moment-later').addEventListener('click', () => dialog.close());
  window.pilot.onHostedMoment(pressed => ask(RETRIES, pressed));
  setTimeout(() => ask(), FIRST_MS);
}
