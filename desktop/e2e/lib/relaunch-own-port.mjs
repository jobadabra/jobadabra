// Job: wait on state
/* global window */
// Starts the test app again on a port of its own and waits for the app's OWN word that its extension socket is open there.
// Why (14 Nov 2026, gl3; run 43607466981, settings suite, Linux; owner rule "a flaky check gets an owner at once"): another program took the port between the choosing and the app's bind; the step
//   trusted the number and polled the wrong program (HTTP 400) until its cap. So the harness asks the app itself (formsOpen().linkOff, lib/server-listen.js) and a taken port is a red that says so.
// Why (20 Dec 2026, run 50632369581): the replacement start on another port is gone. freePort() now picks numbers the system never hands out (own-port.mjs). The gap between the pick and the
//   app's bind stays: a program that asks for that very number (a fixed port in 20000-32767) can still take it, and this red is then the only protection.
import {freePort} from './own-port.mjs';
import {pollUntil, stepTimeLeft} from './wait-on-state.mjs';

/**
 * -> what the app says about its extension socket on `port`: {state: 'listening' | 'busy' | 'other' | 'waiting', code, note}.
 * `linkOffCode` is the app's own claim (`formsOpen().linkOff.code`, '' while its socket is open or not yet tried), `answered` whether GET /extension/pair on the port was the app's answer.
 * Busy comes first: whatever answers on a port the app says is taken is not the app (run 43607466981: HTTP 400).
 */
export function socketVerdict({linkOffCode = '', answered = false, note = ''} = {}) {
  if (linkOffCode === 'EADDRINUSE') return {state: 'busy', code: linkOffCode, note};
  if (linkOffCode) return {state: 'other', code: linkOffCode, note};   // EACCES and the like: another port will not help the app, the red names the code
  return {state: answered ? 'listening' : 'waiting', code: '', note};
}

/** GET /extension/pair on the port as the extension asks it; -> {answered, note}: ours when it says 200, the number it answered otherwise (or why nothing did). */
export async function askPair(port, extensionId) {
  try {
    const reply = await fetch(`http://127.0.0.1:${port}/extension/pair`, {headers: {Origin: `chrome-extension://${extensionId}`}});
    return {answered: reply.ok, note: reply.ok ? '' : `HTTP ${reply.status}`};
  } catch (error) { return {answered: false, note: `no answer (${error.cause?.code || error.message})`}; }   // shown in the hang message: the last state seen
}

/** -> {ok, value} or {ok: false, note}: a read of the app's window that may fail while it is starting; the note names the read and the error's first line, for the red. */
async function tryRead(what, read) {
  try { return {ok: true, value: await read()}; } catch (error) { return {ok: false, note: `${what}: ${String(error.message).split('\n')[0]}`}; }
}

/** Waits (the step's clock) for the restarted app's window to report it is set up again; throws a red naming the last window error. */
async function waitSetUp(ctx, where, wait) {
  let windowNote = '';
  const {value: setUp} = await pollUntil(async () => {
    const seen = await tryRead('the window\'s state', () => ctx.page.evaluate(async () => (await window.pilot.state()).settings.setupDone === true));
    windowNote = seen.ok ? '' : seen.note;
    return seen.ok && seen.value;
  }, value => value, {log: () => {}, what: 'the app set up again', ...wait()});
  if (!setUp) throw new Error(`after the restart (${where}) the app is not set up again${windowNote ? ` (last read ${windowNote})` : ''}`);
}

/** Waits for the app's own word on its extension socket at `port`; -> {state, code, note, problem}. A window that does not answer, or a read that outlived the clock, is "waiting" with a `problem`, never undefined. */
async function waitVerdict(port, {readLinkOff, ask, wait}) {
  const {value, hung} = await pollUntil(async () => {
    const link = await tryRead('the app\'s link state', readLinkOff);
    const answer = await ask(port);
    if (!link.ok) return {state: 'waiting', code: '', note: answer.note, problem: link.note};   // without the app's own word a 200 proves nothing (the squatter case): keep waiting
    return {...socketVerdict({linkOffCode: link.value, ...answer}), problem: ''};
  }, seen => seen.state !== 'waiting', {log: () => {}, what: `the app's extension socket on port ${port}`, ...wait()});
  // A read that outlived the step's clock leaves no verdict: say so instead of "undefined" (Gitar on #4236).
  return hung || !value?.state ? {state: 'waiting', code: '', note: '', problem: 'no reading before the step\'s clock ran out'} : value;
}

/**
 * Quits (`how`) and starts the app again on a free port of its own, once the app says its extension socket is open there; -> the port. Each wait is bounded by the running step's
 * remaining clock (POLL_CAP_MS outside a runner step); a window that does not answer yet counts as "waiting" and its error is named in the red, never dropped.
 * Options: `extensionId` (for the pair ask), `pickPort`/`readLinkOff`/`ask`/`capMs`/`timeLeft` (tests inject them).
 */
export async function relaunchOnOwnPort(ctx, {how = 'quit', extensionId, pickPort = freePort, capMs, timeLeft = stepTimeLeft,
  readLinkOff = () => ctx.page.evaluate(async () => (await window.pilot.formsOpen())?.linkOff?.code || ''), ask = port => askPair(port, extensionId)} = {}) {
  const wait = () => ({capMs: capMs ?? timeLeft()});   // the running step's remaining clock; undefined outside a runner step = pollUntil's own default
  const port = await pickPort();
  await ctx.relaunch({JOBADABRA_PORT: String(port)}, undefined, {how});
  await waitSetUp(ctx, `port ${port}`, wait);
  const {state, code, note, problem} = await waitVerdict(port, {readLinkOff, ask, wait});
  if (state === 'listening') return port;
  throw new Error(`the app's extension socket on port ${port} is ${state}${code ? ` (${code})` : ''}${note ? `, the port answers ${note}` : ''}${problem ? `; ${problem}` : ''}`);
}
