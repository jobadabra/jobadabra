// The presses of a job's Submit as events of the store, each outliving the run's own state: the one reserved attempt, and the person's Submit in their own Chrome with the page's refusal of it.
// Used by background-apply-store.js inside the job's own chain (`serial`). Moved out as it was, 22 Dec 2026 (files stay under 500 lines).

export const RESERVED = 'Background submit reserved';
const PRESSED = 'Submit pressed in Chrome', REFUSED = 'Submit refused by the page';
const ONE_PRESS_MS = 1000;   // a button's click and its form's submit event are one press

const SERVED = new Set(['filled_on_server', 'server_needs_you']), UNKNOWN = 'submission_outcome_unknown';   // words-ok: our own hand-off reason ids

const AFTER = {held_moved: 'moved', held_form: 'form'};

/**
 * A press on the form our server keeps open (lib/held-form.js). 'held_press', written BEFORE the Send leaves: the job is then one whose Submit may have been pressed, so this computer never fills or sends it again, also when the
 * app quits in between. 'held_moved' and 'held_form': what the page was after it (lib/after-send.js words). 'held_back': the site's own word that nothing was sent; it is the filled form it was. Pure. -> the new state, or null (not such a form, or the person already said it was not sent).
 */
export function heldPress(state, step, now) {
  const pressed = !!state.heldWas && state.reason === UNKNOWN;
  if (state.state !== 'needs_user_handoff' || state.attempt || state.submittedAt) return null;
  const after = AFTER[step];
  if ((after || step === 'held_press') && (pressed || SERVED.has(state.reason) && !state.notSentAt)) return {...state, ...(after ? {afterPress: after, afterAt: now} : {}), reason: UNKNOWN, heldWas: pressed ? state.heldWas : state.reason, cloudAt: now, humanPressAt: now};
  if (step !== 'held_back' || !pressed) return null;
  const {heldWas, cloudAt: _at, humanPressAt: _press, afterPress: _after, afterAt: _read, ...rest} = state;
  return {...rest, reason: heldWas};
}

/** `ask(entity, method, args)`: one store call; `serial(url, work)`: the job's own chain; `pressLines`: lib/press-line.js; `sendOwner`: lib/send-owner.js, which tells our site. */
export function createPressEvents({ask, serial, realNow, pressLines, sendOwner}) {
  // The person's own press, held like Full automation's: one reserved attempt (personPress, and handoff's page Submit).
  const reserveFor = (app, session, attempt, source) => ask('events', 'add', {app_id: app.id, kind: RESERVED, at: new Date(realNow()).toISOString(), source, source_id: `background:${session}:${attempt}`, changes: {session, attempt}});
  /**
   * The person's Submit in their own Chrome (extension/messages-learning.js): an event of its own kind, so it outlives the run's state. `reserve` and `sendToCloud` send nothing while one is open.
   * Why not a reservation (A34, agreed with fa, 21 Dec 2026): nobody removes one, so after a press the page refused "Fill it again" would never work on a form that was not sent.
   */
  const noteChrome = (kind, name) => (url, {session, press}) => serial(url, async app => { await ask('events', 'add', {app_id: app.id, kind, at: new Date(realNow()).toISOString(), source: 'Your Submit in Chrome', source_id: `${name}:${session}:${press}`, changes: {session, press}}); pressLines.chrome(url, press, kind === REFUSED); if (kind === REFUSED) sendOwner.chromeEnded(url, 'no'); else sendOwner.chromePressed(url, {session, press}); });
  const pressedInChrome = noteChrome(PRESSED, 'chrome-press'), pressRefused = noteChrome(REFUSED, 'chrome-refused');
  // Whether a press in Chrome may have arrived: only the page's own refusal of that very press settles it (extension/panel-learn.js refusal).
  const openPress = async app => {
    const [presses, refusals] = (await Promise.all([PRESSED, REFUSED].map(kind => ask('events', 'list', {kind})))).map(rows => rows.filter(event => event.app_id === app.id).map(event => event.changes || {}));
    return presses.some(each => !refusals.some(no => no.session === each.session && each.press >= no.press && each.press <= no.press + ONE_PRESS_MS));
  };
  const hasReservation = async app => (await ask('events', 'list', {kind: RESERVED})).some(event => event.app_id === app.id);
  return {reserveFor, pressedInChrome, pressRefused, openPress, hasReservation};
}
