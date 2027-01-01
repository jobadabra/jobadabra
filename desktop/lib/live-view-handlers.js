// The app screen's thin connection to a hidden-browser session's live view (spec 2026-10-27-background-apply-execution, step B): the core is
// desktop/ready-fill/live.mjs attachLive (any channel, any CDP session); here the channel is the window's IPC, so a phone viewer later reuses the
// core with its own channel. Guards: test/guards/rules/ipc.test.js (every call handled), test/unit/ready-fill/live-view-handlers.test.js.
import {storeMs, whenSaidSent, forgetSaidSent} from './send-step.js';
import {createLeftWatch} from './page-left.js';
import {createPressCount, watchPress} from './press-log.js';
import {reportProblem} from './problem-report.js';
import '../i18n/screens-pages.js';
import {t} from '../i18n/native.js';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './root.js';
import {openCdpSession} from './cdp-session.js';
import {openFrameTargets} from './frame-targets.js';
import {leaveField} from './leave-field.js';
import {keepPanelAway} from './panel-away.js';
import {CV_FILES} from '../renderer/cv-files.js';
import {traceOf} from '../renderer/live-trace.js';
import {watchPictures} from './live-quiet.js';
import {createComeBack} from './live-back.js';
import {reliability} from './reliability-records.js';

const liveModule = () => import(pathToFileURL(path.join(ROOT, 'desktop', 'ready-fill', 'live.mjs')).href);
const showModule = () => import(pathToFileURL(path.join(ROOT, 'desktop', 'ready-fill', 'live-show.mjs')).href);

const isClick = message => message?.t === 'mouse' && message.type === 'mousePressed';

/** "Open in my browser": the hand-off of the hidden tab at `address` (live.mjs handoffOf), read over its own short CDP session. */
export async function readHandoff(address, openCdp = openCdpSession, options) {
  const cdp = await openCdp(address);
  try { return await (await liveModule()).handoffOf(cdp, options); } finally { await cdp.detach().catch(() => {}); }
}

/** The hand-off of a page over a session already open (the app's own browser's copy, own-browser-wiring.js): live.mjs handoffOf. */
export const handoffOver = async cdp => (await liveModule()).handoffOf(cdp);

/** Read only the editable fields for a recovery checkpoint, over a short session independent of the preview. */
export const readFormEdit = address => readHandoff(address, undefined, {edits: true});

// Why (5 Nov 2026, owner: the preview is "sometimes broken (\"Try again\")"; spec 2026-11-05-applying-redesign, decision 4): a page that is gone never comes back by asking again, so the card says why and names the way on it really has, Continue (A131, 22 Dec 2026: it named a button the drawer does not offer).
const CLOSED = 'This application\'s form is no longer open in Jobadabra\'s browser: it was stopped, cancelled or the app restarted. Once nothing is left to answer, Continue opens it again.';
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const SLOW_SEND_MS = 20000;   // from the press to the app's answer: past it we hear of it (flow-health.js), on any computer
const PRESS_FAILED = {not_ready: 'This application was already sent, or it was handed to you. Check it in Applying.', covered: 'Something on the page covers its Submit button. Close it in the live page, then press Submit again.',
  not_found: 'The page\'s Submit button is not where it was. Use the page\'s own button in the live view.',
  server: 'Our server is filling this form right now. Press Send again when it is done.'};   // lib/send-owner.js: one owner at a time

// Why the person's Send did not press, in the words of their language; the rest are the app's own sentences above.
const PRESS_SAID = {silent: 'pagesHeldForm.noAnswer', signed_out: 'pagesHeldForm.signedOutAgain', sending: 'pagesReadyTab.unsureLead'};
const pressError = why => (PRESS_SAID[why] ? t(PRESS_SAID[why]) : PRESS_FAILED[why] || PRESS_FAILED.not_found);

function reportEdits(id, keepEdit, channel, stale, log) {
  let pending = null;
  return () => {
    const saving = keepEdit(id);
    if (saving === pending) return;
    pending = saving;
    saving.then(at => {
      if (at !== null && !stale()) channel.send({kind: 'saved', savedAt: at});
    }, () => log('apply', 'manual form edit not kept', {session: id}));
  };
}

/** How many required fields the held page of `id` still shows empty, read as at a Send; null when it cannot be read. */
export async function requiredLeft(page, id, openCdp = openCdpSession) {
  const address = await page(id).catch(() => null);
  if (!address) return null;
  const {pageFacts} = await liveModule();
  const cdp = await openCdp(address), frames = openFrameTargets(address, openCdp);
  try { return (await pageFacts(cdp, {targets: frames.list}))?.left.length ?? null; } finally { await frames.close(); await cdp.detach().catch(() => {}); }
}

/**
 * Register livePage(session) -> {open, error?, held? (lib/held-form.js look)}, liveOpen(session) -> {ok, closed?, error?}, liveInput(session, message), liveClose(session), liveSubmit(session) and liveStop(session). page(session) -> the held tab's loopback CDP address
 * or null; submitControl(session) -> the page's own sending button the form judge named while its ready stands, else ''; stop(session) marks that one stopped.
 * Invariants: one view per session; input reaches only the session it names; a file is answered only from the person's CV or the app's own Open dialog;
 * a view belongs to the window that opened it (the app's, or the page's own window: lib/live-window.js), hears only that one's close, and the newest open takes the picture;
 * a Send says where it is through sendStep(session, {step: 'checking' | 'pressing', at, since}, or null once it is over), and a second press of it joins the first (`beingSent`: clicked, the site has not answered);
 * formDone(session): the form's own report says nothing is left (lib/page-left.js compares the open page with it);
 * a form our server keeps open (`served(tell)`, lib/held-form-wiring.js) has its view, the person's hands and Send there, never here;
 * Submit presses only the judge's button, only after a fresh read of the page finds no required field empty (the person's press: never retried).
 */
export function registerLiveViewHandlers({DEMO = false, storage, ipcMain, toWindow, page, submitControl = async () => '', stop = () => false, getWindow = () => null, dialog, log = () => {}, onPerson = () => {},
  openCdp = openCdpSession, attach = null, core = null, keepEdit = async () => null, savedAt = () => null, keepFile = () => null, liveWindow = null, review = null, filling = () => false, sendStep = () => {}, beingSent = () => false, formDone = () => false, clock = Date.now, served = null, comeBack = createComeBack({log}), onPagePress = async () => {}}) {
  // Why (2026-10-28, Gitar on #2339, twice): a close or a newer open can land at ANY await of an open (the page's address, the CDP session, the attach). Each open takes
  // its token BEFORE the first await and re-checks it after each; a stale open detaches what it opened and attaches nothing. Guard: the class test in test/unit/ready-fill/live-view-handlers.test.js.
  const tokens = new Map();  // session -> the token of the open (or close) that is current
  const views = new Map();   // session -> {input, close}
  const pressed = new Set();   // sessions whose Send was clicked from here: a freeze says on which side of it it came
  const opened = new Set();   // sessions whose view was shown once: the first opening starts at the first field, every later one keeps the place
  const viewers = new Map();   // session -> the window that asked for the current view (its webContents)
  const sayTo = sender => (liveWindow?.owns(sender) ? (channel, payload) => { if (!sender.isDestroyed()) sender.send(channel, payload); } : toWindow);
  // A held form's state and facts reach the drawer too while its picture is in the page's own window: the card and its Send are in the drawer.
  const there = DEMO ? null : served?.((id, message) => {
    const viewer = sayTo(viewers.get(id));
    viewer('liveEvent', {session: id, message});
    if (viewer !== toWindow && ['state', 'needs'].includes(message.kind)) toWindow('liveEvent', {session: id, message});
  });
  const stale = (id, mine) => tokens.get(id) !== mine;
  const retire = id => { const view = views.get(id); views.delete(id); view?.close(); };
  // Why (A226: 25 clicks in a row refused on the owner's Mac and no alert): each view's presses are counted, three dropped in a row are reported, and the count is logged when the view ends.
  const presses = new Map();
  const pressLine = (id, line) => {
    if (!presses.has(id)) presses.set(id, createPressCount(why => { reliability.mark(id, 'clicksDropped'); reportProblem({key: id, signal: 'state', check: 'live-clicks-dropped', code: why}); }));
    presses.get(id).add(line);
    log('apply', 'live view press', {session: id.slice(0, 16), ...line});
  };
  const countEnd = id => { const count = presses.get(id); presses.delete(id); if (count) log('apply', 'live view presses', {session: id, ...count.summary()}); };
  const close = id => { countEnd(id); tokens.set(id, Symbol('live')); pressed.delete(id); there?.close(id); retire(id); };
  const resolveFile = async choice => {
    if (choice === 'cv') { const file = storage.path('cv.pdf'); return fs.existsSync(file) ? file : null; }
    if (choice !== 'pick') return null;
    const picked = await dialog.showOpenDialog(getWindow(), {properties: ['openFile'], filters: [{name: t('native.cvFilter'), extensions: CV_FILES.extensions}]});
    return picked.canceled ? null : picked.filePaths[0] || null;
  };
  // Whether the session's hidden page is open, without opening its picture: the card offers "Watch live" only then (spec 2026-11-05-applying-redesign, decision 4).
  // A browser that does not answer (busy, its 2 s read ran out) is "cannot tell" (open: null), never "closed" (review of [ap] 7/7): only a browser that lists no such tab says closed.
  ipcMain.handle('livePage', async (_, session) => {
    if (DEMO) return {open: false, demo: true, error: 'The demo app has no hidden browser.'};
    if (there?.has(String(session || ''))) return {open: null, held: await there.look(String(session))};
    const address = await page(String(session || ''), {probe: true}).catch(() => undefined);
    const at = savedAt(String(session || ''));
    const result = address === undefined ? {open: null} : address ? {open: true} : {open: false, error: CLOSED};
    return at === null ? result : {...result, savedAt: at};
  });
  ipcMain.handle('liveOpen', async (event, session, options) => {
    const id = String(session || '');
    log('apply', 'live view asked', {session: id});   // each ask is the person's Watch live (or a watched page coming back): the app log says when a picture streamed
    if (DEMO) return {ok: false, error: 'The demo app has no hidden browser.'};
    const mine = Symbol('live');
    tokens.set(id, mine); viewers.set(id, event?.sender); retire(id);
    if (there?.has(id)) { await there.open(id); return {ok: true}; }   // its events say where it stands: connecting, open, offline or over
    return show(id, mine, sayTo(event?.sender), {keepPlace: options?.keepPlace === true});
  });
  // One opening of the view, the person's or (`again`) one that comes back by itself after its connection closed (live-back.js): the same open `mine`, for the same window.
  async function show(id, mine, say, {keepPlace = false, again = false} = {}) {
    const dropped = {ok: false, error: 'The live page was closed before it opened.'};
    const address = await page(id, {opening: true}).catch(() => undefined);
    if (stale(id, mine)) return dropped;
    if (address === undefined) return {ok: false, error: 'Jobadabra\'s browser did not answer. Press Watch live to ask again.'};
    if (!address) return {ok: false, closed: true, error: CLOSED};
    const cdp = await openCdp(address);
    if (stale(id, mine)) { await cdp.detach().catch(() => {}); return dropped; }
    const frames = openFrameTargets(address, openCdp);   // iframes in their own process, read for the page's facts
    let input = () => {}, ended = () => {};
    const left = createLeftWatch({log: line => log('apply', 'live view: what the page still needs', {session: id.slice(0, 16), ...line}), formDone: () => formDone(id), alert: () => reportProblem({key: id, signal: 'state', check: 'ready-open-question', code: 'page-disagrees'})});
    const channel = {send: message => { if (message.kind === 'needs') left.seen(message); say('liveEvent', {session: id, message}); }, onMessage: fn => { input = fn; }, onClose: fn => { ended = fn; }};
    const quiet = watchPictures(cdp);
    const panelBack = say === toWindow ? keepPanelAway(cdp) : () => {};   // the drawer's view only, before its first picture: the own window, away from the drawer, keeps our panel
    const over = () => { panelBack(); quiet.stop(); left.stop(); ended(); frames.close(); };
    const view = {quiet, input: message => input(message), close: over,
      leave: async () => leaveField([cdp, ...(await frames.list().catch(() => [])).map(frame => frame.cdp)])};
    views.set(id, view);
    // Why (2026-10-28, review of the live-view fix; 24 Dec 2026, A288): the window that shows the view marks it open once main says ok, so it must hear when the page went away. A view that was showing is asked for again first (a sleep closes the
    // connection, not the page), and the window keeps its last picture meanwhile: it hears of it only when that did not work.
    let shown = false;
    cdp.on?.('Session.closed', async ({code = 0} = {}) => {
      if (views.get(id) !== view) return;
      views.delete(id); view.close();
      log('apply', 'live view: the connection to the page closed', {session: id.slice(0, 16), code, shown});
      if (!shown && again) return;   // a try that failed: the next one is live-back.js's
      const end = shown ? await comeBack(id, {current: () => !stale(id, mine), open: () => show(id, mine, say, {again: true})}) : 'failed';
      if (['failed', 'gone'].includes(end) && !stale(id, mine)) say('liveEvent', {session: id, message: {kind: 'closed'}});
    });
    try {
      const onEdited = reportEdits(id, keepEdit, channel, () => stale(id, mine), log);
      const firstOpen = !opened.has(id) && !keepPlace;   // Open in form scrolled the held page to the asked field: that place is kept (A134); a plain first opening still starts at the first field (A80)
      const clickLog = (on, message) => watchPress(on, message, line => pressLine(id, line));
      await (attach || (await liveModule()).attachLive)(channel, cdp, {resolveFile, frameTargets: frames.list, onEdited, firstOpen, watchPress: clickLog,
        beforePress: message => onPagePress(id, cdp, message).catch(() => log('apply', 'live view: a press could not be looked at', {session: id.slice(0, 16)})),   // live.mjs asks for presses only
        onFile: (slot, file) => { try { keepFile(id, slot, file); } catch (error) { log('apply', 'the chosen file could not be kept', {session: id, error: String(error?.code || 'failed')}); } }});
    } catch (error) {
      if (!stale(id, mine)) views.delete(id);
      over();
      await cdp.detach().catch(() => {});
      log('apply', 'the live page could not be opened', {session: id});
      return {ok: false, error: 'The live page could not be opened. Press Watch live to ask again.'};
    }
    if (stale(id, mine)) { over(); await cdp.detach().catch(() => {}); return dropped; }
    if (views.get(id) !== view) return dropped;   // it closed while it was being opened
    opened.add(id); shown = true;
    if (!again) onPerson(id, false);   // nobody asked for one that came back by itself
    return {ok: true};
  }
  // A click or a key of the person's in the view, told once in a few seconds: a held check is looked at again, and a page after it counts as asked again (extension/check-passed.js tried).
  const actedAt = new Map();
  const actedOn = (id, message) => {
    if (!(isClick(message) || (message?.t === 'key' && !message.up)) || Date.now() - (actedAt.get(id) || 0) < 3000) return;
    actedAt.set(id, Date.now()); onPerson(id, true);
  };
  const kept = (id, why) => pressLine(id, {sent: false, why});   // a click that never reached the page (A207)
  // Why (22 Dec 2026, A207 and A108: a click the window kept back is logged here too, as one line of the press log with its reason; a view froze on the form after a confirmed Send, and nothing said whether its pictures stopped or were dropped): the screen reports each change of its view's
  // state and of the Send's status; main writes it as codes and counts only, checked again here (traceOf), never what the page says.
  ipcMain.handle('liveTrace', (_, session, fact) => { if (['picture-moved', 'not-taking-input'].includes(fact?.press)) { kept(String(session || ''), fact.press); return true; } const line = traceOf(fact || {}); if (line) log('apply', 'live view state', {session: String(session || '').slice(0, 16), ...line}); return true; });
  const sends = new Map();   // session -> its Send at work
  // A108: the screen painted nothing for a while. One line only when pictures were still sent, or the page moved on: codes and counts, never what the page shows.
  ipcMain.handle('liveQuiet', async (_, session, quietMs) => {
    const id = String(session || ''), view = views.get(id), ms = Number(quietMs) || 0;
    const found = view ? await view.quiet.check(ms) : null;
    if (!found || views.get(id) !== view || !(found.sentSince || found.pageChanged)) return false;
    log('apply', 'live view froze', {session: id.slice(0, 16), quietS: Math.round(ms / 1000), stage: pressed.has(id) || sends.has(id) || beingSent(id) ? 'after' : 'before', ...found});
    return true;
  });
  // Why (21 Dec 2026; A96 and A207, 22 Dec 2026; a kept click is logged, or it looks like a list that will not open): the page's own window does not follow the card, so main itself keeps the person's hands off a form the app is filling, or checking and pressing Send on (owner, 22 Dec 2026: the view is open then), and answers {held: true} (with sending: true for a Send) so the window can say why nothing happened.
  // held: the window says why nothing happened (A96)
  ipcMain.handle('liveInput', (_, session, message) => {
    const id = String(session || '');
    if (there?.has(id)) return there.input(id, message) || {held: true};
    if (filling(id) || sends.has(id)) {
      if (isClick(message)) kept(id, sends.has(id) ? 'sending' : 'filling');
      return {held: true, ...(sends.has(id) ? {sending: true} : {})};
    }
    if (isClick(message) && !views.has(id)) kept(id, 'no-view');
    if (views.has(id)) actedOn(id, message);
    views.get(id)?.input(message); return true;
  });
  // Why (21 Dec 2026; A176, 22 Dec 2026): the drawer closes its view when the person leaves the page, only its own, so the same form shown in its own window goes on. Before it closes, the field they typed
  // in is left (lib/leave-field.js): nobody sees that cursor any more, and nothing may keep waiting for it.
  ipcMain.handle('liveClose', async (event, session) => {
    const id = String(session || ''), view = views.get(id);
    if (viewers.get(id) !== event?.sender) return true;
    countEnd(id); there?.close(id);
    tokens.set(id, Symbol('live')); views.delete(id);   // closed from this moment, also for an open under way
    await view?.leave?.();
    view?.close();
    return true;
  });
  // The page in its own window: the window opens its own view of it (renderer/live-window.js), which takes the picture from the drawer's.
  ipcMain.handle('liveWindowOpen', (_, session, title) => {
    if (DEMO || !liveWindow) return {ok: false, error: 'The demo app has no hidden browser.'};
    liveWindow.open(String(session || ''), String(title || 'Jobadabra').slice(0, 200));
    return {ok: true};
  });
  ipcMain.handle('liveWindowClose', (_, session) => { liveWindow?.close(String(session || '')); return true; });
  ipcMain.handle('liveWindowSession', () => liveWindow?.session() || '');
  // Stop while the hidden fill runs: this application only; the controller hands it to the person at once (lib/background-apply-controller.js stopOne).
  ipcMain.handle('liveStop', async (_, session) => (DEMO ? {ok: false, error: 'The demo app has no hidden browser.'} : {ok: !!(await stop(String(session || '')))}));
  // The review before Send (lib/review-answers.js): every answer the form holds, and the person's correction of one.
  ipcMain.handle('reviewRead', (_, session) => (DEMO || !review ? {ok: false, demo: true} : review.read(String(session || ''))));
  ipcMain.handle('reviewSet', (_, session, ask) => (DEMO || !review ? {ok: false, why: 'demo'} : review.set(String(session || ''), ask)));
  ipcMain.handle('reviewFile', async (_, session, ask) => {
    const file = DEMO || !review ? null : await resolveFile('pick');
    return file ? review.setFile(String(session || ''), ask, file) : {ok: false, why: 'cancelled'};
  });
  // `shown`: the answers the person read in the review; when the page no longer holds exactly those, nothing is pressed.
  // Why (21 Dec 2026, Codex on #5083): a Send waits for the corrections of the same form already on their way to the page (`turn`), then compares with what the person read: if the correction changed it, nothing is sent.
  // Why (seen live by the owner, 21 Dec 2026, 0.9.84): the checks before the click took many seconds with nothing said; a second press meanwhile answered "Not submitted", while the first was on its way.
  // "Review and submit" on a full form that is not offered for Send: the open page scrolls to its own sending button; the person presses it there.
  ipcMain.handle('liveShowSend', async (_, session) => {
    const address = DEMO ? null : await page(String(session || '')).catch(() => null);
    if (!address) return {ok: false};
    const {showSend} = await showModule(), cdp = await openCdp(address).catch(() => null);
    if (!cdp) return {ok: false};   // the page closed between the two
    const frames = openFrameTargets(address, openCdp);
    try { return {ok: await showSend(cdp, {targets: frames.list})}; } finally { await frames.close(); await cdp.detach().catch(() => {}); }
  });
  ipcMain.handle('liveSubmit', (_, session, shown) => {
    const id = String(session || '');
    if (there?.has(id)) return there.send(id);
    if (sends.has(id)) return sends.get(id);
    if (!DEMO && beingSent(id)) return {ok: true, sending: true};   // clicked already, the site has not answered: nothing is pressed again
    const at = clock(), storeAt = storeMs();
    let clickAt = 0, clicked = null;   // `clicked`: the click itself done, {clickMs, storeClickMs}
    const done = () => { clicked = {clickMs: clock() - at, storeClickMs: storeMs() - storeAt}; };
    if (!DEMO) whenSaidSent(id, () => log('apply', 'the person\'s Send: the drawer says Sent', {session: id, sentMs: clock() - at, storeMs: storeMs() - storeAt}));
    const clicking = () => { pressed.add(id); clickAt = clock(); sendStep(id, {step: 'pressing', at, since: clickAt}); };
    const work = async () => {
      let result = null;
      try { return (result = await sendNow(id, shown, clicking, done)); } finally {
        const over = clock();
        sendStep(id, null);
        if (!result?.ok) forgetSaidSent(id);
        // A slow Send that went out is slow, never a failed try (A298); one that did not go out stays a failure with the same code.
        if (over - at > SLOW_SEND_MS) { if (result?.ok) review?.slow?.(id); else review?.tell?.(id, 'send-slow'); }
        log('apply', 'the person\'s Send', {session: id, sent: result ? result.ok : !!clickAt, checkMs: (clickAt || over) - at, pressMs: clickAt ? over - clickAt : 0, ...clicked});
      }
    };
    if (!DEMO) sendStep(id, {step: 'checking', at, since: at});
    const run = DEMO ? sendNow(id, shown, clicking) : review?.turn ? review.turn(id, work) : work();
    sends.set(id, run);
    return run.finally(() => sends.delete(id));
  });
  async function sendNow(id, shown, clicking, done = () => {}) {
    if (DEMO) return {ok: false, error: 'The demo app has no hidden browser.'};
    const control = await submitControl(id).catch(() => '');
    if (!control) return {ok: false, error: 'Jobadabra has not found this form ready to send. Use the page\'s own Submit in the live view.'};
    const address = await page(id).catch(() => null);
    if (!address) return {ok: false, error: 'This application\'s hidden form is not open.'};
    const {pageFacts, pressText} = core || await liveModule();
    const cdp = await openCdp(address), frames = openFrameTargets(address, openCdp);
    try {
      // Why (28 Oct 2026, owner's live view design): the window's count can be a frame old; the page is read again at the press.
      const facts = await pageFacts(cdp, {targets: frames.list});
      if (!facts) return {ok: false, error: 'The page could not be read. Press Submit again in a moment.'};
      if (facts.left.length) return {ok: false, left: facts.left.length, error: `${plural(facts.left.length, 'required field')} left. Fill ${facts.left.length === 1 ? 'it' : 'them'} in the live page first.`};
      // Why (21 Dec 2026, Claude review of #5083): a Send from the review always names the answers it showed; none (not read yet, or a failed read) is no Send. Only the person's own Submit of the page, with no review, passes nothing at all.
      if (shown !== undefined && !Array.isArray(shown)) return {ok: false, error: 'The page could not be read. Press Submit again in a moment.'};
      const changed = Array.isArray(shown) && review ? await review.changedBeforeSend(id, cdp, {targets: frames.list}, shown) : [];
      if (!changed) return {ok: false, error: 'The page could not be read. Press Submit again in a moment.'};
      if (changed.length) return {ok: false, changed};
      // Held as a press before the click, like Full automation's (A13, 19 Dec 2026): no receipt is "check whether it went through", never Ready to send again.
      const press = Object.assign(async () => { const answer = await pressText(cdp, control); if (answer?.ok) done(); return answer; }, {shown: liveWindow?.session() === id});   // pressed with the form's own window open (lib/press-line.js)
      clicking();
      const pressed = await submitControl(id, press);
      log('apply', pressed.ok ? 'the person pressed Submit in the live view: pressed' : 'the person pressed Submit in the live view: not pressed', {session: id, why: pressed.why || ''});
      return pressed.ok ? {ok: true} : {ok: false, error: pressError(pressed.why)};
    } finally { await frames.close(); await cdp.detach().catch(() => {}); }
  }
  // Why (21 Dec 2026, review of #5083): a window that closes after the drawer has moved on is the last viewer of its page; nothing else would end its stream.
  return {retireOwnedBy: (session, owner) => { const id = String(session || ''); if (owner && viewers.get(id) === owner) close(id); }};
}
