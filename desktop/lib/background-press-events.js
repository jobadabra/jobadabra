// The presses of a job's Submit as events of the store, each outliving the run's own state: the one reserved attempt, and the person's Submit in their own Chrome with the page's refusal of it.
// Used by background-apply-store.js inside the job's own chain (`serial`). Moved out as it was, 22 Dec 2026 (files stay under 500 lines).

export const RESERVED = 'Background submit reserved';
const PRESSED = 'Submit pressed in Chrome', REFUSED = 'Submit refused by the page';
/** The one id of a reserved press in the store's events. */
export const pressId = (session, attempt) => `background:${session}:${attempt}`;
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

/** Why a Send past its permit must not be clicked after all: the person's own click came meanwhile, or a Stop. '' when it may. */
export const lateStop = (pressed, stopped) => (pressed ? UNKNOWN : stopped ? 'stopped' : '');
/** Whether this run's Submit may already have gone out, by its own state. */
export const unsure = state => state.reason === UNKNOWN || !!state.personPressAt;

/** `ask(entity, method, args)`: one store call; `serial(url, work)`: the job's own chain; `pressLines`: lib/press-line.js; `sendOwner`: lib/send-owner.js, which tells our site. */
export function createPressEvents({ask, serial, realNow, pressLines, sendOwner, wait = ms => new Promise(done => setTimeout(done, ms)), log = () => {}, load, save}) {
  // The person's own press, held like Full automation's: one reserved attempt (personPress, and handoff's page Submit). The store keeps one event per source_id, so writing it again adds no row.
  const reserveFor = (app, session, attempt, source) => ask('events', 'add', {app_id: app.id, kind: RESERVED, at: new Date(realNow()).toISOString(), source, source_id: pressId(session, attempt), changes: {session, attempt}});
  /**
   * The same reservation written beside the job's chain, after the person's click: tried again after 2 s and 10 s; a run that still has none when the app starts again gets it then (reserveMissing).
   * Why (A298 follow-up, 24 Dec 2026, coordinator 27: "the drawer should say Sent at once"): written inside the chain it took 27 s on a busy Mac, and the site's confirmation waited behind it.
   * Never throws; the saved "submitting" state with its attempt is what refuses a second Send meanwhile.
   */
  const reserveBehind = async (app, session, attempt, source) => {
    for (const pause of [0, 2000, 10000]) {
      if (pause) await wait(pause);
      try { await reserveFor(app, session, attempt, source); return true; } catch (error) { log('apply', 'the Send\'s reservation not written yet', {session, error: String(error?.message || error).slice(0, 120)}); }
    }
    return false;
  };
  /** At a start after a quit: the person's pressed run (`humanPressAt` and its attempt) gets its reservation if none was written. Only the event; the run's state stays as it is. */
  const reserveMissing = async (app, state) => { if (state?.attempt && state.humanPressAt && !await hasReservation(app)) await reserveFor(app, state.session, state.attempt, 'Your Send'); };
  /**
   * The person's Submit in their own Chrome (extension/messages-learning.js): an event of its own kind, so it outlives the run's state. `reserve` and `sendToCloud` send nothing while one is open.
   * Why not a reservation (A34, agreed with fa, 21 Dec 2026): nobody removes one, so after a press the page refused "Fill it again" would never work on a form that was not sent.
   */
  const latestOpen = (open, session) => Math.max(0, ...open.filter(each => each.session === session).map(each => each.press));
  // The press is also marked on the run itself, which a quit and a restart read anyway (lib/background-continue.js noPress): no list of events there.
  const mark = async (app, kind, press) => {
    const state = await load(app);
    if (!state) return;
    if (kind === PRESSED) await save(app, {...state, personPressAt: press});
    else if (state.personPressAt) await save(app, {...state, personPressAt: latestOpen(await openPresses(app), state.session)});
  };
  const noteChrome = (kind, name) => (url, {session, press, view}) => serial(url, async app => { await ask('events', 'add', {app_id: app.id, kind, at: new Date(realNow()).toISOString(), source: 'Your Submit in Chrome', source_id: `${name}:${session}:${press}`, changes: {session, press, ...(view ? {view} : {})}}); pressLines.chrome(url, press, kind === REFUSED); await mark(app, kind, press); });
  const inChrome = noteChrome(PRESSED, 'chrome-press'), refusedInChrome = noteChrome(REFUSED, 'chrome-refused');
  // Our site hears of a press first: the store's write may take seconds, and a quit in them left the site with nothing (1 Jan 2027).
  // Counted at once, before any store call: a Send already past its look at the store asks again right before it presses, also for a click still being written (Server applying, 1 Jan 2027).
  const noted = new Map(), writing = new Map();   // url -> presses noted in this run of the app; those not yet in the store
  const add = (map, url, by) => map.set(url, (map.get(url) || 0) + by);
  const watch = url => { const before = noted.get(url) || 0, had = writing.get(url) > 0; return () => had || writing.get(url) > 0 || (noted.get(url) || 0) !== before; };
  const pressedInChrome = (url, press) => {
    add(noted, url, 1); add(writing, url, 1); sendOwner.chromePressed(url, press);
    return inChrome(url, press).finally(() => add(writing, url, -1));
  };
  // Our site holds one mark for the job: it is told "not sent" only when no press is left open.
  const pressRefused = async (url, press) => { await refusedInChrome(url, press); if (!await serial(url, openPress)) sendOwner.chromeEnded(url, 'no'); };
  // Whether a press in Chrome may have arrived: only the page's own refusal of that very press settles it (extension/panel-learn.js refusal), or the person's "No" (settleOpen).
  // One noted by the live view (lib/page-press.js) is stamped by the app a moment before the page's own stamp, so its refusal may be dated either side of it.
  const matches = (each, no) => no.session === each.session && each.press <= no.press + ONE_PRESS_MS && each.press >= no.press - (each.view ? ONE_PRESS_MS : 0);
  const openPresses = async app => {
    const [presses, refusals] = (await Promise.all([PRESSED, REFUSED].map(kind => ask('events', 'list', {kind})))).map(rows => rows.filter(event => event.app_id === app.id).map(event => event.changes || {}));
    return presses.filter(each => !refusals.some(no => matches(each, no)));
  };
  const openPress = async app => (await openPresses(app)).length > 0;
  const settle = async (app, presses, source) => { for (const {session, press} of presses) await ask('events', 'add', {app_id: app.id, kind: REFUSED, at: new Date(realNow()).toISOString(), source, source_id: `said-no:${session}:${press}`, changes: {session, press}}); };
  /** The person's "No, it wasn't": every press open now is answered by it. */
  const settleOpen = async app => settle(app, await openPresses(app), 'Your Submit in Chrome');
  /**
   * The page named what it needs: that refuses the run's latest press only. An earlier one with no word may have sent the application (a sent form may come back empty), so it stays open.
   * -> {left: a press of this job is still open, at: this run's latest open one, 0 for none}.
   */
  const settleRefused = async (app, session) => {
    const all = (await ask('events', 'list', {kind: PRESSED})).filter(event => event.app_id === app.id && event.changes?.session === session);
    const latest = Math.max(0, ...all.map(event => event.changes.press));
    await settle(app, (await openPresses(app)).filter(each => each.session === session && each.press >= latest - ONE_PRESS_MS), 'Your Submit in Chrome');
    const open = await openPresses(app);
    return {left: open.length > 0, at: latestOpen(open, session)};
  };
  /**
   * What a hand-over means for the person's own Submit on the page. Our site hears of one with no word yet (never a named refusal, never one the extension says did not leave).
   * -> true when their Cancel must be asked "did it go?" instead: their own click may have sent it.
   */
  function askAfterTheirPress(url, state, session, {reason, afterPress, readAt, refused}) {
    if (reason === 'cancelled') return !!state.personPressAt && !state.attempt;
    if (!refused && reason === UNKNOWN && !state.attempt && state.reason !== UNKNOWN && afterPress !== 'unsent') sendOwner.chromePressed(url, {session, press: readAt || realNow()});
    return false;
  }
  /**
   * The ids of the job's reserved presses. The person's "No" settles those there were and the run's own (lib/not-sent.js), never one made after it.
   * Ids, not a count or a time: a reservation may be written after that answer (reserveBehind), and a store may keep times to the minute only.
   */
  const reservations = async app => (await ask('events', 'list', {kind: RESERVED})).filter(event => event.app_id === app.id).map(event => event.source_id || '');
  const hasReservation = async app => (await reservations(app)).length > 0;
  const msOf = at => (typeof at === 'number' ? at : Date.parse(at || '') || 0), WEEK_MS = 7 * 86400000;
  /** At start (`items`: the window's list), the person's Sends of the last week that the site confirmed: each gets its reservation if none was written (the app quit first). Adds only that event, never throws. */
  const reserveSent = items => Promise.all(items.filter(item => item.background?.state === 'receipt_confirmed' && msOf(item.background.submittedAt) > realNow() - WEEK_MS).map(item => serial(item.url, async app => {
    const state = await load(app);   // the window's record has no humanPressAt: the store's state says whether it was the person's Send, and when
    if (state?.session === item.id && state.state === 'receipt_confirmed' && msOf(state.humanPressAt) > realNow() - WEEK_MS) await reserveMissing(app, state);
  }).catch(error => log('apply', 'a sent Send\'s reservation could not be added at start', {session: item.id, error: String(error?.message || error).slice(0, 120)}))));
  return {reserveFor, reserveBehind, reserveMissing, reserveSent, pressedInChrome, pressRefused, openPress, settleOpen, settleRefused, watch, askAfterTheirPress, hasReservation, reservations};
}
