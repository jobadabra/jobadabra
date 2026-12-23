// Turning Always on on, with the question first when it is needed (lib/cloud-consent-site.js): the app answers `needsConsent`, the person reads what leaves the computer and says yes or no, and only a yes turns it on.
// Every "Turn on Always on" button goes through here, so none can forget to ask. Guard: test/unit/renderer/cloud-consent-ask.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {refusedWords} from './schedule-line.js';

const openQuestion = async given => (await import('./pages/always-on-protect.js')).askCloudConsent(given);

/** -> what window.pilot.hostedOn answers, or {ok: false, cancelled: true} when the person said no: Always on stays off, and that is no error. */
export async function turnOnAsked(given = {}, {pilot = window.pilot, ask = openQuestion} = {}) {
  const first = await pilot.hostedOn(given);
  if (!first?.needsConsent) return first;
  const said = await ask({copy: first.copy === true});   // 'copy': they read and agreed to the 7 more days too; a yes given without those words never counts for them
  return said ? pilot.hostedOn({...given, agreed: first.needsConsent, ...(said === 'copy' ? {agreedCopy: true} : {})}) : {ok: false, cancelled: true};
}

const word = key => t(`pagesCloudConsent.${key}`);
/** What the card shows: null (nothing), or {line, button, agreed, refused} (`button` is '' after a yes: "Turn off and delete" takes it back): after a yes, `refused` is why our servers would still not take a run (the line then says that). A no our servers have not confirmed is said so, also while they cannot be reached: the copies are not called deleted. Pure. */
export const consentLine = (on, consent) => (on && consent?.owed ? {line: word('stopFailed'), button: word('allow'), agreed: false} : !on || !consent?.open ? null : consent.agreed ? {line: refusedWords(consent.refused) || word('rowOn'), button: '', agreed: true, refused: consent.refused || ''} : {line: word('rowOff'), button: word('allow'), agreed: false});
