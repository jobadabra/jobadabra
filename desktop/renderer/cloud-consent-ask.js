// Turning Always on on, with the question first when it is needed (lib/cloud-consent-site.js): the app answers `needsConsent`, the person reads what leaves the computer and says yes or no, and only a yes turns it on.
// Every "Turn on Always on" button goes through here, so none can forget to ask. Guard: test/unit/renderer/cloud-consent-ask.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {refusedWords} from './schedule-line.js';

const openQuestion = async given => (await import('./pages/always-on-protect.js')).askCloudConsent(given);
const offerStore = async (...given) => (await import('./store-ask-once.js')).offerStore(...given);

// "Restore it, or replace it?" lives in pages/restore.js, which leads to pages that lead back here: app.js hands it over at start, so the two files do not import each other. Not handed over: nothing is replaced.
let openStored = null;
/** Sets the window's question about a stored copy: async ({restore}: whether our servers can also give it back) -> 'restore' | 'replace' | 'cancel'. */
export const askStoredWith = ask => { openStored = ask; };

/** -> what window.pilot.hostedOn answers, or {ok: false, cancelled: true} when the person said no: Always on stays off, and that is no error.
 *  `askStored`: our servers hold a copy from another computer, and turning on here would write over it, so the person chooses first (pages/restore.js); null: nobody can be asked now, and it stays off with the reason. */
export async function turnOnAsked(given = {}, {pilot = window.pilot, ask = openQuestion, askStored = openStored, then = offerStore} = {}) {
  // Turned on and confirmed by our site: the question about the copy follows (only when one is due; store-ask-once.js).
  const turnedOn = done => { if (done?.ok) then(true, {pressed: true, pilot}).catch(() => {}); return done; };
  const first = await pilot.hostedOn(given);
  if (first?.stored) {
    const restore = first.restore !== false;
    if (!askStored) return {ok: false, status: 409, error: t(restore ? 'pagesRestore.storedLater' : 'pagesRestore.storedLead')};
    return await askStored({restore}) === 'replace' ? turnOnAsked({...given, replace: true}, {pilot, ask, askStored, then}) : {ok: false, cancelled: true};
  }
  if (!first?.needsConsent) return turnedOn(first);
  const said = await ask({copy: first.copy === true});   // 'copy': they read and agreed to the 7 more days too; a yes given without those words never counts for them
  return said ? turnedOn(await pilot.hostedOn({...given, agreed: first.needsConsent, ...(said === 'copy' ? {agreedCopy: true} : {})})) : {ok: false, cancelled: true};
}

/** The app's word for a yes of askCloudConsent: 'yes-copy' when its words said the 7 more days too. Pure. */
export const saidYes = yes => (yes === 'copy' ? 'yes-copy' : 'yes');

/** The same question for one job the person sent to our servers without that yes (Always on is on already). -> null when they said no (nothing is kept, nothing is sent), else the app's answer to the yes: {ok} or {ok: false, error}. */
export async function agreeFirst({pilot = window.pilot, ask = openQuestion} = {}) {
  const consent = await pilot.cloudConsent().catch(error => ({ok: false, error: error.message}));
  if (!consent?.open) return {ok: false, error: consent?.error || ''};   // the site does not take a yes now
  const yes = await ask({on: true, copy: consent.copy?.open === true});
  return yes ? pilot.cloudConsent(saidYes(yes)).catch(error => ({ok: false, error: error.message})) : null;
}

const word = key => t(`pagesCloudConsent.${key}`);
/** What the card shows: null (nothing), or {line, button, agreed, refused} (`button` is '' after a yes: "Turn off and delete" takes it back): after a yes, `refused` is why our servers would still not take a run (the line then says that). A no our servers have not confirmed is said so, also while they cannot be reached: the copies are not called deleted. Pure. */
export const consentLine = (on, consent) => (on && consent?.owed ? {line: word('stopFailed'), button: word('allow'), agreed: false} : !on || !consent?.open ? null : consent.agreed ? {line: consent.refused ? `${refusedWords(consent.refused)}. ${word('whileOpen')}` : word('rowOn'), button: '', agreed: true, refused: consent.refused || ''} : {line: word('rowOff'), button: word('allow'), agreed: false});
