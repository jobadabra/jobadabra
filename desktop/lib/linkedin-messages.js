// LinkedIn messages, read directly (owner, 15 Dec 2026: "let's not rely on gmail. Let's read it directly from linkedin"; "every 3 hours plus once at app start", at random minutes, only
// while the app is open): the switch (Settings → Connections → LinkedIn; on by default once LinkedIn is signed in: "decide for the user: defaults ON"), the schedule, "Read now", and
// the hand-off of what was read to the engine (src/ai/linkedin_messages.py: the Gmail check's own classification; a recruiter's message becomes a "Recruiter outreach" lead).
// The read itself: lib/linkedin-messages-read.js, in its own short-lived hidden browser (lib/linkedin-browser.js MESSAGES_FOLDER, deleted when it ends). A sign-in page or check
// is told once (lib/linkedin-notice.js through lib/linkedin-session.js noteRun, the one sign-in state); a slow-down pauses every LinkedIn step a day (the one shared pause).
// Settings: settings.linkedinMessages = {on?, cursor, last: {state, at, conversations, updates}, okAt}. Privacy: message text is only in a private file the engine reads and this
// deletes at once; never in settings, a log line or telemetry. Guard: test/unit/main/linkedin-messages.test.js.
import fs from 'node:fs';
import {linkedinReadBrowser, MESSAGES_FOLDER} from './linkedin-browser.js';
import {readMessages} from './linkedin-messages-read.js';
import * as realSession from './linkedin-session.js';
import {extensionToken} from './server-env.js';
import {writePrivate} from './private-file.js';
import {log as appLog} from './log.js';

export const EVERY_MS = 3 * 3600 * 1000;
export const JITTER_MS = 20 * 60 * 1000;     // "at random minutes": each next read lands anywhere in ±20 min of the 3 h
export const FIRST_MS = [60 * 1000, 4 * 60 * 1000];   // the read at app start: 1-4 min after, not in the start's own rush
const IN_FILE = 'linkedin-messages-in.json';

const mine = storage => storage.settings().linkedinMessages || {};
const save = (storage, patch) => storage.saveSettings({linkedinMessages: {...mine(storage), ...patch}});

/** The switch: on unless the person turned it off. It reads only while LinkedIn is signed in. */
export const isOn = storage => mine(storage).on !== false;
/** Whether a read can happen now: the switch on and a LinkedIn sign-in kept (lib/linkedin-session.js signedIn). */
export const active = storage => isOn(storage) && realSession.signedIn(storage);

/** What the Settings row shows: {on, active, signedIn, last: {state, at, updates} | null, okAt (the last good read), everyHours}. Never a message or a name. */
export function view(storage) {
  const last = mine(storage).last;
  return {on: isOn(storage), active: active(storage), signedIn: realSession.signedIn(storage), last: last ? {state: last.state, at: last.at, updates: Number(last.updates) || 0} : null, okAt: mine(storage).okAt || '', everyHours: EVERY_MS / 3600000};
}

/** The switch from the Settings row or ⌘K: writes only `on`; -> the row's new view. */
export function setOn(storage, on) { save(storage, {on: !!on}); return view(storage); }

/** The delay to the next scheduled read: EVERY_MS ± JITTER_MS. */
export const nextDelay = (random = Math.random) => EVERY_MS + Math.round((random() * 2 - 1) * JITTER_MS);

// The engine's last line: {"handled", "pending", "items"} (src/ai/linkedin_messages.py main).
const countsOf = stdout => { try { return JSON.parse(String(stdout).trim().split('\n').pop()); } catch { return null; } };
const updatesOf = stdout => { const text = `\n${String(stdout).trim()}`; const at = text.lastIndexOf('\nUpdates:\n'); return at < 0 ? [] : text.slice(at + 10).split('\n').slice(0, -1).filter(Boolean); };   // the lines between "Updates:" and the counts

/**
 * One read and its hand-off. Every seam is injected: `browser` (the read's own; default a new one, disposed after), `read` (lib/linkedin-messages-read.js), `runEngine`
 * (pipeline.run), `readSession`, `tell` (lib/linkedin-notice.js), `port`/`token`. -> {state, updates, conversations}; also kept as settings.linkedinMessages.last.
 */
export async function readOnce(storage, {trigger = 'schedule', browser = null, read = readMessages, runEngine, readSession = realSession.readSession, tell = () => {}, log = appLog,
  port = Number(process.env.JOBADABRA_PORT || 47111), token = () => extensionToken(storage), now = Date.now, signal = null} = {}) {
  const finish = (state, extra = {}) => {
    const last = {state, at: new Date(now()).toISOString(), updates: extra.updates || 0, conversations: extra.conversations || 0};
    save(storage, {last, ...(extra.cursor ? {cursor: extra.cursor} : {}), ...(state === 'done' ? {okAt: last.at} : {})});
    log('linkedin-messages', 'read', {trigger, state, conversations: last.conversations, updates: last.updates, blocked: extra.blocked || 0});   // counts only
    return last;
  };
  if (!isOn(storage)) return finish('off');
  if (!realSession.signedIn(storage)) return finish('no-session');
  if (realSession.pausedUntil(storage) > now()) return finish('limited');
  const session = readSession();
  if (!session?.li_at) return finish('no-session');
  const own = browser || linkedinReadBrowser(storage, {}, MESSAGES_FOLDER);
  if (!own.ready()) return finish('no-browser');
  let result;
  try {
    await own.start({port, token: typeof token === 'function' ? token() : token});
    result = await read({browser: own, session, cursor: mine(storage).cursor || null, signal, now, log});
  } catch (error) {
    result = {state: error?.code === 'BACKGROUND_BROWSER_MISSING' ? 'no-browser' : 'failed'};
  } finally {
    if (!browser && own.dispose && !(await own.dispose())) log('linkedin-messages', 'the read browser\'s folder was not removed; the next start removes it', {folder: MESSAGES_FOLDER});
  }
  if (result.pauseUntil) realSession.notePause(storage, result.pauseUntil);
  if (['signed-out', 'check'].includes(result.state)) tell(realSession.noteRun(storage, {state: result.state, at: new Date(now()).toISOString()}));   // the one sign-in state; told once
  const conversations = result.conversations || [];
  if (!result.cursor) return finish(result.state, {blocked: result.blocked});
  // The engine owns what is new (its ledger) and the classification; the cursor moves only when it took everything.
  const file = storage.path(IN_FILE);
  let counts = null, updates = [];
  try {
    writePrivate(file, JSON.stringify({readAt: new Date(now()).toISOString(), since: mine(storage).okAt || null, baseline: !!result.baseline, conversations}));
    const {code, stdout} = await runEngine(storage, ['src.ai.linkedin_messages', '--items', file]);
    counts = code === 0 ? countsOf(stdout) : null;
    updates = counts ? updatesOf(stdout) : [];
  } catch { counts = null; } finally {
    fs.rmSync(file, {force: true});
  }
  const took = counts && !counts.pending;
  return finish(took ? result.state : 'failed', {cursor: took ? result.cursor : null, conversations: conversations.length, updates: updates.length, blocked: result.blocked});
}

/**
 * The schedule: once at app start (FIRST_MS later) and then every EVERY_MS ± JITTER_MS, only while the app runs; one read at a time ("Read now" joins a running one).
 * -> {readNow(trigger) -> promise of the last read, stop()}.
 */
export function startMessages(storage, deps = {}, {setTimer = setTimeout, clearTimer = clearTimeout, random = Math.random} = {}) {
  let running = null, timer = null, stopped = false;
  const readNow = (trigger = 'you') => {
    running ||= readOnce(storage, {...deps, trigger}).catch(() => ({state: 'failed'})).finally(() => { running = null; });
    return running;
  };
  const plan = delay => { if (!stopped) timer = setTimer(() => { (active(storage) ? readNow('schedule') : Promise.resolve()).finally(() => plan(nextDelay(random))); }, delay); };
  plan(FIRST_MS[0] + Math.round(random() * (FIRST_MS[1] - FIRST_MS[0])));
  return {readNow, stop: () => { stopped = true; if (timer) clearTimer(timer); }};
}
