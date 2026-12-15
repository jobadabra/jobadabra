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
  const [jobs, license] = await Promise.all([window.pilot.jobs(), window.pilot.license()]);
  const count = jobCounts(jobs).total;
  return count ? firstWords({count, latest: moment.latest, pro: license?.license?.kind === 'pro'}) : null;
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
      $('hosted-moment-title').textContent = words.title;
      $('hosted-moment-text').textContent = words.body;
      const go = $('hosted-moment-go'), email = hosted.email || hosted.shared || '';
      $('hosted-moment-body').replaceChildren();
      if (first) draft.value ||= email;   // the field always shows, with the known address in it: the person sees where the jobs go
      // The update question (lib/always-on-moments.js 'update'): its press is the yes, said in its one line, so no second dialog; its field has no helper line (owner, 15 Dec 2026: "very smooth").
      const update = moment.moment === 'update';
      const turnOn = bindHostedOffer({body: $('hosted-moment-body'), button: go, email: first ? '' : email, emailField: () => (update ? emailField('hosted-moment-email', undefined, '') : emailField('hosted-moment-email')), draft,
        turnOn: update ? given => turnOnAsked(given, {ask: async () => true}) : turnOnAsked, onSuccess: async sentTo => {
          dialog.close();
          toastMessage(t('pagesFocusReports.alwaysOn'), await turnedOnText(sentTo), NO_PLACE.itself, 'good');
          window.dispatchEvent(new Event('hosted-changed'));
          window.dispatchEvent(new Event('always-on-turned-on'));   // the one question about what it opened (pages/always-on-confirm.js)
        }});
      $('hosted-moment-body').append(...(words.lines || []).map(line => el('p', 'muted small', line)));
      go.onclick = turnOn;
      await window.pilot.hostedMomentShown(moment.moment);   // once: recorded as it opens, so Escape or Not now never brings it back
      dialog.showModal();
      return true;
    }});
  }
  $('hosted-moment-later').addEventListener('click', () => dialog.close());
  window.pilot.onHostedMoment(pressed => ask(RETRIES, pressed));
  setTimeout(() => ask(), FIRST_MS);
}
