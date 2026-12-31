// "Turn on Always on" in the quit pop-up (pages/quit-popup.js), without the window: a limit on every call to the app, and what is true when an answer does not come. Guard: test/unit/renderer/quit-popup.test.js.
import {turnOnAsked} from './cloud-consent-ask.js';
import {plainError} from './run-warnings.js';

export const LIMIT_MS = 10 * 1000;
const LATE = {late: true};

/** Turns Always on on with a limit on every call to the app; the time the person takes for the question about their data does not count. `later(result)` gets the answer of a call that came after its limit.
 *  -> {name: 'on' | 'profile' | 'refused' | 'failed' | 'unknown', text?}. Nothing is "on" without the site's word. */
export async function turnOn({pilot, email = '', say, ask, limit = LIMIT_MS, later = () => {}}) {
  await say('turning', {email});
  const limited = {hostedOn: given => {
    const call = Promise.resolve().then(() => pilot.hostedOn(given)).catch(() => ({ok: false}));
    let timer;
    return Promise.race([call, new Promise(resolve => { timer = setTimeout(resolve, limit, LATE); })]).then(done => {
      clearTimeout(timer);
      if (done === LATE) call.then(answer => answer?.needsConsent ? null : outcome(answer, {pilot, say}).then(later));
      return done;
    });
  }};
  const done = await turnOnAsked(email ? {email} : {}, {pilot: limited, askStored: null, ...(ask ? {ask} : {})});
  return outcome(done, {pilot, say});
}

async function outcome(done, {pilot, say}) {
  if (done?.cancelled) { await say('settled'); return {name: 'refused'}; }
  if (done?.ok) {
    await say('settled');
    const sent = !done.warning || !!(await Promise.resolve(pilot.hostedState()).catch(() => null))?.copiedAt;   // a warning can also be about the address: the profile counts
    return {name: sent ? 'on' : 'profile'};
  }
  if (done?.status) { await say('settled'); return {name: 'failed', text: plainError(done.error)}; }   // the site answered no
  // No answer, or none in time: the request may have arrived all the same, so the site is asked what it holds.
  const site = await say('check');
  return !site?.known ? {name: 'unknown'} : site.on ? {name: site.profile ? 'on' : 'profile'} : {name: 'failed'};
}
