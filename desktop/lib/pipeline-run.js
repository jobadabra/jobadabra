// Owns: run(), the one place a Python engine command is spawned: its output lines, the silence watchdog (LIMITS), the result file,
// the run-end listeners (onRunEnd), and stopRunning() for quitting the app.
// Guarded by: test/unit/main/pipeline-run.test.js, test/unit/main/run-stopped.test.js, test/unit/renderer/stopped-head.test.js, test/unit/main/stop-task.test.js, test/unit/main/demo.test.js.
// Split out of pipeline.js (a pure move); pipeline.js re-exports everything.
import * as demo from './demo.js';
import * as demoSearch from './demo-search.js';
import * as engineLog from './engine-log.js';
import {notePausedSafely} from './ai-paused.js';
import {aiStop} from '../renderer/ai-stop.js';
import {log as appLog} from './log.js';
import * as inFlight from './engine-runs-in-flight.js';
import * as movingPause from './moving-pause.js';
import * as strays from './engine-strays.js';
import {readResult} from './run-result.js';
import {spawn} from 'node:child_process';
import {killTree} from './kill-tree.js';
import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {awakeNow, crossedSleep, sleptMs} from './awake.js';
import {noteOpened} from './opened-rows.js';
import {isDemo, pipelineEnv, python, readable, REPO} from './pipeline-env.js';
import {isProgressStep, quietText} from './pipeline-lines.js';
import {ticketRunning} from './pipeline-queue.js';
import {draftsKits, scoresJobs} from './pipeline-args.js';
import {runWarnings} from '../renderer/run-warnings.js';
import {errorLineOf, UNSAID_EXIT} from './run-failure.js';
import {closeOrRetry, endingOf} from './run-ending.js';

// Design (31 Oct 2026, owner: "the quit-ends-all-children fix is a user bug"; the area was patched before: effa70b reset exit, 6b7fec3 data job): an engine child has three states.
//   running  → exited, by itself or by one of the two verdicts that end it:
//   the silence/total watchdog (every engine command except those that wait on a person, UNWATCHED), and the app's end (quit, restart, reset, import → stopRunning()).
// `children` is the one owner: run() adds every engine child at its spawn (src.focus and every read, task or not) and removes it on its 'exit'. The app's end is not over until
// stopRunning() has resolved, i.e. until each child has emitted 'exit': the quit and the exit-restart wait for it (lib/lifecycle.js, main.js), never a timed poll.
const children = new Set();
/** True while any engine child (a task or an untracked read) has not yet emitted 'exit'; the quit asks it before leaving. Takes nothing, reads `children`. */
/** A failed private run: `willAskAgain`, the caller asks once more, so only the last try is reported; `silent`, who did not answer (a fixed word). */
const unanswered = (errorKind, stdout, asksAgain) => ({willAskAgain: !!errorKind && asksAgain.includes(errorKind), silent: errorKind === 'NoAnswer' && /NoAnswer: Notion did not answer/.test(stdout) ? 'Notion' : ''});   // about Notion

export const hasChildren = () => children.size > 0;
/** Ends the engine runs an earlier start of the app left behind (lib/engine-strays.js). */
export const endStrays = storage => strays.end(storage, new Set([...children].map(child => child.pid)));
const stopping = new WeakMap();   // child → its one stop: a reaper that calls stopRunning() again and again adds no listener and no timer
/**
 * Ends every engine child and what it started, and resolves when each child has exited. SIGTERM to its group first (the engine closes its Notion row); a child that ignores it gets
 * SIGKILL after LIMITS.killAfterMs (an escalation, not a wait for a state); once the child has exited, its group gets SIGKILL too, so a grandchild that ignores SIGTERM (the `claude -p`
 * behind an AI call, a browser) does not outlive it (Windows: taskkill /T already ended the tree). A child whose exit never comes (an uninterruptible process) does not hold the quit
 * for ever: it resolves after twice LIMITS.killAfterMs and says so in the log. Resolves at once when none runs.
 */
export const stopRunning = options => Promise.all([...children].map(child => stopChild(child, options))).then(() => {});
/** Ends one engine child the same way (lib/read-ahead.js): its run ends as stopped, never as failed. Resolves when it has exited. */
export function stopChild(child, options) {
  if (stopping.has(child)) return stopping.get(child);
  const done = new Promise(resolve => {
    if (child.exitCode !== null || child.signalCode !== null) { resolve(); return; }
    const hard = setTimeout(() => killTree(child, {...options, signal: 'SIGKILL'}), LIMITS.killAfterMs);
    const giveUp = setTimeout(() => { appLog('run', 'a stopped engine run did not exit', {pid: child.pid}); resolve(); }, LIMITS.killAfterMs * 2);
    hard.unref?.(); giveUp.unref?.();
    child.once('exit', () => {
      clearTimeout(hard); clearTimeout(giveUp);
      if (process.platform !== 'win32') killTree(child, {signal: 'SIGKILL'});   // the group the leader left behind (kill-tree.js: kill(-pid))
      resolve();
    });
    killTree(child, options);
  });
  stopping.set(child, done);
  return done;
}
/** Whether the silence/total watchdog watches this engine command (args[0] of `python -m`): all but the ones that wait on a person or a download. */
export const isWatched = command => LIMITS.watchAll || !UNWATCHED.has(command);
// Commands that wait on a person or on a long download by design, so silence is no verdict: the Google sign-in and its mail wait, the transcription, the add-on installs.
// Why (31 Oct 2026, owner): every other engine command is watched (src.focus hung for the SDK's 10 minutes on a silent AI, unseen); this list is the only exception.
const UNWATCHED = new Set(['src.sources.google', 'src.ai.transcribe', 'pip']);
// Run `python -m <args>` in the repo; resolve with {code, stdout}; each output line goes to onLine (made readable).
// stdout itself stays as printed, for the callers that parse it.
// Every finished run is told to these (technical reports: a failed run, with its last lines; lib/telemetry.js).
const runEnd = new Set();
export const onRunEnd = listener => runEnd.add(listener);
// A run of the engine (`python -m …`, every command but UNWATCHED) that stops talking, or lasts far too long, is stopped, said so in the log and reported (technical
// reports: run_failed with timedOut). 2 Oct 2026: a friend's search sat "Running" for 40 minutes (every AI call waiting on a Claude Code that
// did not answer) and nothing, not the row in Notion, not a report, said it was stuck. SIGTERM lets the engine close its Notion row.
// The end-to-end journey shortens the silence limit (JOBADABRA_E2E_IDLE_MS) so a hung AI can be tested in under a minute; never set for a user.
const E2E_IDLE = process.env.JOBADABRA_E2E ? Number(process.env.JOBADABRA_E2E_IDLE_MS) || 0 : 0;
export const LIMITS = {idleMs: E2E_IDLE || 15 * 60 * 1000, totalMs: 45 * 60 * 1000, checkMs: E2E_IDLE ? 1000 : 5000, killAfterMs: E2E_IDLE ? 3000 : 8000, watchAll: false};   // watchAll: tests watch the UNWATCHED commands too
// What a person reads when the app stopped a silent run (the row, its detail, the toast, the bottom bar). #185: it said only "no output for 10 s", with no
// next step. The prefix stays: tests and the technical log match it.
export const stoppedReason = timedOut => `Stopped by Jobadabra: ${timedOut}. The run went quiet, so it was stopped. Run it again; if it keeps stopping, check your AI key or plan in Settings.`;
// `stopAfterMs`: a run whose time is up after that long is stopped then (`endedByTime` says so), e.g. Find jobs' 180 s (lib/search-steps.js); a run whose answer is no use after that long is stopped then (7 Oct 2026: Claude's filter choices went on for 130 s after
// the page had been read without them, slowing every other Claude call of a Find jobs using your browser run).
// `ofTheMove`: the move of the person's data, which a large Notion makes last over an hour and which cannot go on from the middle: only silence ends it.
// `inTask`: the kind of task whose command this is, when its output does not go through the task's own line handler.
// `logArgs`: what the logs and the run-end listeners see instead of `args` (a store call's arguments are the person's data). `privateOutput`:
// stdout is the caller's alone, never written to engine.log, onLine, the tail or a report (a store call's answer is the person's records;
// logs say identities, never content). stderr is still logged: it is the engine's own words.
// The type of a private run's failure ("OperationalError" of {"error": "OperationalError: …"}, "NoAnswer" of Notion's "NoAnswer: Notion did not answer", Sentry 6Z); its message may hold the person's data, so only the type is kept,
// and the system's error number when it has one ("OSError errno 22": Sentry APP-7M gave a bare "OSError").
export const errorKindOf = stdout => {
  const text = String((() => { try { return JSON.parse(String(stdout).trim().split('\n').pop()).error; } catch { return ''; } })() || '');
  const kind = /^"?([A-Za-z_][\w.]*(?:Error|Exception|Exit)\b|[A-Z][a-z]+(?:[A-Z][a-z]+)+(?=:))/.exec(text)?.[1] || '';   // words-ok: matches a Python exception type name in our own engine's error, not page text
  const number = /^\w+: \[(Errno|WinError) (\d+)\]/.exec(text);   // words-ok: Python's own form of a system error
  return kind && number ? `${kind} ${number[1].toLowerCase()} ${number[2]}` : kind;
};

/** Runs `python -m <args>` (see runNow) and tells lib/engine-runs-in-flight.js about it, so a store move can wait for the runs already running. One asked for while the data moves starts after it. */
export const run = (...call) => movingPause.moving() && !call[4]?.ofTheMove ? movingPause.over().then(() => run(...call)) : inFlight.track(runNow(...call).then(done => { if (!isDemo()) notePausedSafely(call[0], done.result?.ai, appLog); return done; }), {bounded: isWatched(call[1][0])});
// Why (17 Dec 2026, the owner's live test via fa: "AI paused" came minutes after the stop, at the run's end): the engine's own stop line ("AI limit reached: … engine gemini",
// src/ai/cost.py stop_line) keeps the stop the moment it is printed, so the pop-up and the hold do not wait for the run to end. One line per run is enough.
// The caller's onLine is never wrapped: Stop finds a run's command through that very handler (test/unit/main/stop-task.test.js).
export function stopHearer(storage) {
  let heard = isDemo();
  return line => {
    const stop = !heard && aiStop({log: [line]});
    if (stop) { heard = true; notePausedSafely(storage, {engine: stop.engine, answered: 0, stopped: stop.reason}, appLog); }
  };
}

function runNow(storage, args, onLine = () => {}, extraEnv = {}, {stopAfterMs = 0, logArgs = null, privateOutput = false, inTask = '', onChild = null, asksAgain = [], onText = null, ofTheMove = false} = {}) {
  if (isDemo() && demoSearch.isSearchRun(args)) return demoSearch.play(onLine);   // Find jobs in the demo: the scripted search (lib/demo-search.js)
  if (isDemo() && demoSearch.isQuietStep(args)) return Promise.resolve({code: 0, stdout: ''});
  if (isDemo() && !demo.pipelineAllowed(args)) { onLine('Demo mode: nothing runs and nothing is sent.'); return Promise.resolve({code: 1, stdout: ''}); }
  const started = Date.now(), tail = [], warned = [], shown = logArgs || args;
  const told = onLine;
  // The run's output is written down as it comes (logs/engine.log) and its two markers go to the app log, so a run
  // that went wrong can be read back afterwards instead of being lost with the window (1 Oct 2026).
  const runId = extraEnv.JOBADABRA_RUN_ID || randomBytes(6).toString('hex');
  const resultFile = path.join(os.tmpdir(), `jp-result-${runId}.json`);
  engineLog.start(shown, new Date(), runId);
  appLog('run', `start: python -m ${shown.join(' ')}`, {run_id: runId});
  onLine = line => { tail.push(line); if (tail.length > 30) tail.shift(); told(line); };
  // The task this command belongs to (its output goes to the task's own log): Stop ends it, and a stopped task starts no next step.
  const ticket = ticketRunning();
  const owner = ticket && (told === ticket.tee || (inTask && ticket.kind === inTask)) ? ticket : null;   // inTask: a command a run of that kind starts with its own line handler (visits.js engineJson): Stop ends it too (25 Oct 2026)
  if (owner?.stopped) { engineLog.end({code: null, seconds: 0, runId}); return Promise.resolve({code: null, stdout: '', result: null, runId, timedOut: false}); }
  const start = (aboutFile, chains = null) => new Promise((resolve, reject) => {
    const originsFile = chains?.kitsFile(runId) || '';   // what each kit answer rested on: for this computer's record only (lib/answer-chain.js)
    const child = spawn(python(), ['-m', ...args], {cwd: REPO, detached: process.platform !== 'win32', env: {...pipelineEnv(storage), ...extraEnv,
      JOBADABRA_RUN_ID: runId, JOBADABRA_RESULT_FILE: resultFile, JOBADABRA_TIME_UP_FILE: path.join(os.tmpdir(), `jp-timeup-${runId}`), ...(aboutFile ? {JOBADABRA_ABOUT_YOU_FILE: aboutFile} : {}), ...(originsFile ? {JOBADABRA_KIT_ORIGINS_FILE: originsFile} : {})}});
    children.add(child);
    if (child.pid) strays.note(storage, child.pid, args[0]);
    onChild?.(child);   // a caller that must end this one command by itself (Cancel sign-in), by the child's own handle
    owner?.children.add(child);
    child.on('exit', () => { children.delete(child); owner?.children.delete(child); strays.forget(storage, child.pid); });
    child.on('error', () => { children.delete(child); owner?.children.delete(child); });   // a spawn that failed (no python) has no exit: it must not stay a child for the rest of the session
    let endedByTime = false, hardKill = null;
    const timeUpFile = path.join(os.tmpdir(), `jp-timeup-${runId}`);   // the engine reads it in its SIGTERM handler (src/notion/cron_runs.py stop_reason): a time-up, not a Stop press
    const stopper = stopAfterMs ? setTimeout(() => {
      endedByTime = true;
      try { fs.writeFileSync(timeUpFile, ''); } catch {}
      appLog('run', `stopped after ${Math.round(stopAfterMs / 1000)} s: python -m ${shown.join(' ')} (its time was up)`, {run_id: runId});
      killTree(child);   // SIGTERM: the engine closes its row and leaves (src/run_log.py); what it saved per item stays
      hardKill = setTimeout(() => killTree(child, {signal: 'SIGKILL'}), LIMITS.killAfterMs);   // a step that ignores SIGTERM is not left running
    }, stopAfterMs) : null;
    child.on('exit', () => { clearTimeout(stopper); clearTimeout(hardKill); });
    child.on('close', () => { try { fs.unlinkSync(timeUpFile); } catch {} try { if (aboutFile) fs.unlinkSync(aboutFile); } catch {} try { if (originsFile) chains.takeKits(originsFile); } catch {} });
    let stdout = '', buffer = '', lastOutputAt = awakeNow(), timedOut = '', killTimer = null, rowUrl = '';
    const startedAwake = awakeNow(), sleptBefore = sleptMs();   // the watchdog's clock leaves out the time the computer slept (lib/awake.js)
    const watch = isWatched(args[0]) ? setInterval(() => {
      if (timedOut) return;
      const quiet = awakeNow() - lastOutputAt, total = awakeNow() - startedAwake;
      timedOut = quiet > LIMITS.idleMs ? `no output for ${quietText(quiet)}` : total > LIMITS.totalMs && !ofTheMove ? `still running after ${Math.round(total / 60000)} min` : '';
      if (!timedOut) return;
      appLog('run', `watchdog: python -m ${shown.join(' ')} stopped, ${timedOut}`, {run_id: runId, last: tail.at(-1) || ''});
      onLine(`⚠️ ${stoppedReason(timedOut)} The last thing it did: ${tail.findLast(isProgressStep) || 'nothing yet'}`);
      killTree(child);
      killTimer = setTimeout(() => killTree(child, {signal: 'SIGKILL'}), LIMITS.killAfterMs);
    }, LIMITS.checkMs) : null;
    const hear = stopHearer(storage);
    const note = line => { if (!endedByTime && !privateOutput && warned.length < 20) for (const text of runWarnings([line])) if (!warned.includes(text)) warned.push(text); };   // kept as they come: a stopped run may leave no result file (lib/run-failure.js runWarned)
    const lines = chunk => {
      buffer += chunk;
      const parts = buffer.split(/\r?\n/);  // Windows ends lines with \r\n
      buffer = parts.pop();
      parts.filter(Boolean).forEach(raw => { engineLog.line(raw); onLine(readable(raw)); note(readable(raw)); hear(readable(raw)); const opened = /^Cronjob run logged: (\S+)/.exec(raw)?.[1]; if (opened) { rowUrl = opened; noteOpened(storage, opened); } });
    };
    child.stdout.on('data', data => { lastOutputAt = awakeNow(); stdout += data; onText?.(String(data)); if (!privateOutput) lines(String(data)); });
    child.stderr.on('data', data => { lastOutputAt = awakeNow(); lines(String(data)); });
    child.on('error', reject);
    child.on('close', async exitCode => {
      clearInterval(watch);
      clearTimeout(killTimer);
      const code = timedOut ? (exitCode || 124) : exitCode;   // a killed run is a failed run, whatever status the signal gave
      if (buffer) { engineLog.line(buffer); onLine(readable(buffer)); }
      const seconds = Math.round((Date.now() - started) / 1000);
      const result = readResult(resultFile);
      try { fs.unlinkSync(resultFile); } catch {}
      const stopped = !timedOut && (endedByTime || stopping.has(child) || !!owner?.stopped);
      const errorKind = privateOutput && code ? errorKindOf(stdout) : '';
      // `asksAgain`: the caller asks once more after this kind of failure, so only the last try is reported. `silent`: who did not answer, a fixed word.
      const {willAskAgain, silent} = unanswered(errorKind, stdout, asksAgain);
      const slept = crossedSleep(sleptBefore);   // the computer slept during this run, or is still waking: a failure may be the sleep's (lib/run-failure.js runFailure)
      if (code === 1 && !stopped && !timedOut && !errorKind && !errorLineOf(tail)) {
        engineLog.line(UNSAID_EXIT);
        onLine(UNSAID_EXIT);
      }
      if (result && code !== 0 && !endedByTime) result.ok = false;   // a time-up keeps what the engine published (it closed its row as ended, not failed)
      engineLog.end({code, seconds, runId});
      appLog('run', `end: python -m ${shown.join(' ')} -> exit ${code} in ${seconds}s`, {run_id: runId, tail: tail.slice(-3)});
      for (const listener of runEnd) { try { listener({args: shown, code, seconds: Math.round((Date.now() - started) / 1000), tail: [...tail], warned: [...warned], runId, timedOut, endedByTime, stopped, result, errorKind, slept, willAskAgain, silent}); } catch {} }
      // Killed (by the watchdog, or from outside: no exit code), so it could not close its own row. Windows ends it by force and gives a code (kill-tree.js taskkill /F): its time-up counts as killed.
      if ((timedOut || exitCode === null || (endedByTime && process.platform === 'win32')) && rowUrl) {
        const {status, reason} = endingOf(timedOut ? {summary: stoppedReason(timedOut)} : {endedByTime});
        const {closeStopped} = await import('./run-history.js');
        await closeOrRetry(() => closeStopped(storage, rowUrl, reason, {status}), runId);
      }
      resolve({code, stdout, result, runId, timedOut, endedByTime, slept});
    });
  });
  // Why (owner, 28 Oct 2026, D1b; 12 Dec 2026, the fit score): a run that drafts kits or scores jobs gets the CV with the Experience bank from About you, in a file of its own for this run.
  // Loaded only for such a run: the store imports this file, and About you's CV reading pulls in the CV and form modules (an import cycle at load).
  if (!draftsKits(args) && !scoresJobs(args)) return start('');
  const about = import('./about-you.js').then(module => module.writeBundle(storage, 'kit', path.join(os.tmpdir(), `jp-about-you-${runId}.json`))).catch(() => '');
  const chains = draftsKits(args) ? import('./answer-chain.js').then(module => module.answerChainsFor(storage)).catch(() => null) : null;
  return Promise.all([about, chains]).then(([file, kept]) => {
    if (!owner?.stopped) return start(file, kept);
    try { if (file) fs.unlinkSync(file); } catch {}
    engineLog.end({code: null, seconds: 0, runId});
    return {code: null, stdout: '', result: null, runId, timedOut: false};
  });
}
