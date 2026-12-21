// The presses of a job's Submit as events of the store, each outliving the run's own state: the one reserved attempt, and the person's Submit in their own Chrome with the page's refusal of it.
// Used by background-apply-store.js inside the job's own chain (`serial`). Moved out as it was, 22 Dec 2026 (files stay under 500 lines).

export const RESERVED = 'Background submit reserved';
const PRESSED = 'Submit pressed in Chrome', REFUSED = 'Submit refused by the page';
const ONE_PRESS_MS = 1000;   // a button's click and its form's submit event are one press

/** `ask(entity, method, args)`: one store call; `serial(url, work)`: the job's own chain; `pressLines`: lib/press-line.js. */
export function createPressEvents({ask, serial, realNow, pressLines}) {
  // The person's own press, held like Full automation's: one reserved attempt (personPress, and handoff's page Submit).
  const reserveFor = (app, session, attempt, source) => ask('events', 'add', {app_id: app.id, kind: RESERVED, at: new Date(realNow()).toISOString(), source, source_id: `background:${session}:${attempt}`, changes: {session, attempt}});
  /**
   * The person's Submit in their own Chrome (extension/messages-learning.js): an event of its own kind, so it outlives the run's state. `reserve` and `sendToCloud` send nothing while one is open.
   * Why not a reservation (A34, agreed with fa, 21 Dec 2026): nobody removes one, so after a press the page refused "Fill it again" would never work on a form that was not sent.
   */
  const noteChrome = (kind, name) => (url, {session, press}) => serial(url, async app => { await ask('events', 'add', {app_id: app.id, kind, at: new Date(realNow()).toISOString(), source: 'Your Submit in Chrome', source_id: `${name}:${session}:${press}`, changes: {session, press}}); pressLines.chrome(url, press, kind === REFUSED); });
  const pressedInChrome = noteChrome(PRESSED, 'chrome-press'), pressRefused = noteChrome(REFUSED, 'chrome-refused');
  // Whether a press in Chrome may have arrived: only the page's own refusal of that very press settles it (extension/panel-learn.js refusal).
  const openPress = async app => {
    const [presses, refusals] = (await Promise.all([PRESSED, REFUSED].map(kind => ask('events', 'list', {kind})))).map(rows => rows.filter(event => event.app_id === app.id).map(event => event.changes || {}));
    return presses.some(each => !refusals.some(no => no.session === each.session && each.press >= no.press && each.press <= no.press + ONE_PRESS_MS));
  };
  const hasReservation = async app => (await ask('events', 'list', {kind: RESERVED})).some(event => event.app_id === app.id);
  return {reserveFor, pressedInChrome, pressRefused, openPress, hasReservation};
}
