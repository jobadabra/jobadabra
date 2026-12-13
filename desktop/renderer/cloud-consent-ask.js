// Turning Always on on, with the question first when it is needed (lib/cloud-consent-site.js): the app answers `needsConsent`, the person reads what leaves the computer and says yes or no, and only a yes turns it on.
// Every "Turn on Always on" button goes through here, so none can forget to ask. Guard: test/unit/renderer/cloud-consent-ask.test.js.
const openQuestion = async () => (await import('./pages/always-on-protect.js')).askCloudConsent();

/** -> what window.pilot.hostedOn answers, or {ok: false, cancelled: true} when the person said no: Always on stays off, and that is no error. */
export async function turnOnAsked(given = {}, {pilot = window.pilot, ask = openQuestion} = {}) {
  const first = await pilot.hostedOn(given);
  if (!first?.needsConsent) return first;
  return await ask() ? pilot.hostedOn({...given, agreed: first.needsConsent}) : {ok: false, cancelled: true};
}
