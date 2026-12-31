// The night's run (private spec jobadabra-lab:docs/specs/2026-10-17-ready-to-send.md): read the batch with the night token, start ONE browser with the night's copy of the extension and the stand-in app, fill each job in its own tab, one after the other,
// post only counts to the Worker after each (it can answer "stop": the night's cost cap), and keep every filled tab open for the morning. A fill or a read never presses Submit or an account button (extension-copy.mjs, no-submit.mjs); only the `auto` task may press, once per job, through submit-gate.js (auto-night.mjs).
// Counts only leave this file: no field value, no address in a log. Guard: desktop/test/unit/ready-fill/ready-fill.test.js; the one-night image check is hosted/ready-fill/image-check.mjs in jobadabra-web.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {fillJob} from './fill-job.mjs';
import {discard} from './fill-video.mjs';
import {handoff as handoffOf} from './live.mjs';
import {answererFor, siteClient} from './night-ai.mjs';
import {endNight, openNightBrowser} from './night-browser.mjs';
import {net} from './no-submit.mjs';
import {createStandIn} from './stand-in.mjs';

export const EXTENSION_DIR = process.env.EXTENSION_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'extension');
// Pure: what a job cost us, micro-USD: the container's seconds (standard-1: 4 GiB memory + 8 GB disk + CPU, measured ≈ $0.000012 a second) plus the AI the extension reported.
export const costMicro = (ms, usd = 0) => Math.round((Number(ms) || 0) / 1000 * 12 + (Number(usd) || 0) * 1e6);

// Why a night failed, for the owner's /state (behind the night token) and the log: the error's first words, with any address cut out (counts and words only).
export const why = error => String(error?.message || error).replace(/\b(?:https?|wss?):\/\/\S+/g, '<address>').split('\n')[0].slice(0, 160);

// The fill's video to the site (Watch the fill): sealed there, deleted with the job's data. A failed upload loses only the video. -> the HTTP status, or 0.
export async function sendVideo(fetchImpl, site, token, job, video) {
  if (!video?.path) return 0;
  try {
    const response = await fetchImpl(`${site}/api/ready/video?job=${encodeURIComponent(job)}&secs=${video.secs}`, {method: 'PUT', headers: {authorization: `Bearer ${token}`, 'content-type': 'video/webm'}, body: fs.readFileSync(video.path)});
    return response.status;
  } catch { return 0; } finally { discard(video.path); }
}

// A held form's hand-off to the site (Open in my browser after the container is gone; owner, 18 Oct 2026: "Yes, sealed, 24 h max"): the page, its storage and its fields,
// sealed there and deleted with the form's data. Read now, while the tab is fresh; a failed read or upload loses only the stored copy. -> the HTTP status, or 0.
// night: what the morning replays instead of judging again (owner, 18 Oct 2026: "It should be all cached... instant"): the page's role and the night's AI answers; `open`: the required questions the fill left empty (stand-in.mjs openOf), for the app to ask.
export async function sendHandoff(fetchImpl, site, token, job, page, read = handoffOf, night = {}) {
  if (!page) return 0;
  try {
    const body = JSON.stringify({...await read(page), night});
    const response = await fetchImpl(`${site}/api/ready/handoff?job=${encodeURIComponent(job)}`, {method: 'PUT', headers: {authorization: `Bearer ${token}`, 'content-type': 'application/json'}, body});
    return response.status;
  } catch { return 0; }
}

// Pure: the job's log line: counts, words and upload statuses only, never a field value, an address or a cookie.
export const jobLine = ({id, done, blocked, video, handoff}) => ({id, state: done.state, filled: done.filled, left: done.left, wall: done.wall || '', elsewhere: done.elsewhere ?? null, ms: done.ms, blocked,
  video: done.video ? {bytes: done.video.bytes, secs: done.video.secs, sent: video} : null, handoff});

// Pure: a container holding no night (a fresh one the site woke after a deploy, or one already closed) answers "gone" (410) on the morning's calls, so the runner stops it again.
export const gone = (night, status) => !night && status.state === 'idle';

async function post(fetchImpl, site, token, route, body, signal = undefined) {
  const response = await fetchImpl(`${site}/api/ready/${route}`, {method: body ? 'POST' : 'GET', headers: {authorization: `Bearer ${token}`, 'content-type': 'application/json'}, body: body ? JSON.stringify(body) : undefined, ...(signal ? {signal} : {})});
  return response.json().catch(() => ({}));
}

// The cloud runner's tasks (spec docs/superpowers/specs/2026-11-08-cloud-browser-runner-design.md): `fill` is Ready to send's night (the default, so a run that names none is unchanged), `readiness` reads each form only,
// `auto` is Full automation from the cloud: each job pressed at most once, only through submit-gate.js (auto-night.mjs). Any other name is refused before the batch is read.
// Why (10 Nov 2026, cs 3/4; owner: "Build it now (Recommended)"): `auto` became a task with its gate and guard (cs 1/4) and the site's stamps and reservation (cs 2/4) in place.
// Why (owner, 13 Nov 2026: "lets' keep Linkedin and Google sessions/credentials windows/mac only"): the `linkedin` probe task (ap 1/6) is gone; the site refuses it too (web).
export const TASKS = ['fill', 'readiness', 'auto'];

// chromium: Playwright's (main.mjs passes `playwright`'s; the fixture proof passes the desktop's), so this file loads without a browser package. task: one of TASKS.
// -> {held: Map(jobId -> page), context, close()} once every job has been tried (a fill's pages stay open); a read holds no page and also returns {results}.
export async function runNight({chromium, site, token, takePauses = TAKE_PAUSES_MS, task = 'fill', fetchImpl = fetch, log = () => {}, fillSeconds = 120, extraArgs = [], launchOptions = {}, record = null, settleMs = 3000, readerOptions = {}, egress = null, hold = false}) {   // extraArgs/launchOptions: the fixture proof's host rules and certificate (proof.mjs); egress: the container's floor (jobadabra-web ready-fill/egress-floor.mjs), or null
  if (!TASKS.includes(task)) throw new Error(`unknown night task: ${String(task).slice(0, 20)}`);
  const batch = await post(fetchImpl, site, token, 'batch');
  const held = new Map(), told = new Set();   // told: the jobs whose result the site already has
  if (!batch.ok || batch.stop || !batch.jobs?.length) { log('nothing to do', {stop: !!batch.stop}); return {held, close: async () => {}}; }
  try {
    if (task === 'readiness') {
      // Why (8 Nov 2026, code review of cloud runner 1/4): loaded only for a read, so the fill night's image runs without the read's files (lib/triage-reader.js, ladder/rung2-sketch.js) until web 2/4 adds them.
      const {readAll} = await import('./read-night.mjs');
      const over = async () => { const again = await post(fetchImpl, site, token, 'batch').catch(() => ({})); return again.ok === false || !!again.error || !!again.stop; };
      const tell = {result: body => post(fetchImpl, site, token, 'result', body), stepper: job => stepper({fetchImpl, site, token, job}), costMicro: ms => costMicro(ms), over};
      const {results} = await readAll({batch, chromium, extensionDir: EXTENSION_DIR, tell, told, log, extraArgs, launchOptions, readerOptions, client: siteClient({site, token, fetchImpl})});
      return {held, results, close: async () => {}};
    }
    if (task === 'auto') return {held, ...await autoNight({batch, chromium, site, token, fetchImpl, log, told, extraArgs, launchOptions, egress, takePauses}), close: async () => {}};
    return await fillAll({told, batch, chromium, site, token, fetchImpl, log, fillSeconds, extraArgs, launchOptions, held, record, settleMs, takePauses, press: hold ? await personsPress({site, token, fetchImpl, log, egress}) : null});
  } catch (error) {   // the night could not start or stopped: each job not yet told is told, so the card says so at once instead of "waiting" until the night's end
    const failed = task === 'readiness' ? {task, state: 'failed', read: null, why: NIGHT_FAILED, ms: 0, costMicro: 0} : task === 'auto' ? {task, state: 'failed', why: NIGHT_FAILED, ms: 0, costMicro: 0}   // auto: a job with a press already told itself (auto-night.mjs)
      : {state: 'failed', filled: 0, left: 0, humanCheck: false, wall: NIGHT_FAILED, ms: 0, costMicro: 0};
    for (const job of batch.jobs.filter(job => !held.has(job.id) && !told.has(job.id))) await post(fetchImpl, site, token, 'result', {job: job.id, ...failed}).catch(() => {});
    throw error;
  }
}

// The `auto` task (auto-night.mjs, loaded only for it): the site's calls with the night token: the job's one attempt (/reserve), its Stop (the live line's answer), each outcome (/result).
async function autoNight({batch, chromium, site, token, fetchImpl, log, told, extraArgs, launchOptions, egress, takePauses}) {
  const {autoAll} = await import('./auto-night.mjs');
  const over = async () => { const again = await post(fetchImpl, site, token, 'batch').catch(() => ({})); return again.ok === false || !!again.error || !!again.stop; };
  const tell = {result: body => post(fetchImpl, site, token, 'result', body), stepper: job => stepper({fetchImpl, site, token, job, takes: true, pauses: takePauses}), costMicro: ms => costMicro(ms), over,
    reserve: job => post(fetchImpl, site, token, 'reserve', {job}),
    stopped: async job => (await post(fetchImpl, site, token, 'progress', {job, step: 'submitting'})).stop === true};
  const client = siteClient({site, token, fetchImpl});
  return autoAll({batch, chromium, extensionDir: EXTENSION_DIR, tell, client, answer: await answererFor({batch, site, token, fetchImpl}), told, log, extraArgs, launchOptions, egress});
}

// A held run's way out for the person's own Submit (held-press.mjs, loaded only for it): the site keeps the one attempt. Words only in the log.
async function personsPress({site, token, fetchImpl, log, egress}) {
  const {createHeldPress} = await import('./held-press.mjs');
  const {confirmationOf, submitOf} = await import('./held-send.mjs'), client = siteClient({site, token, fetchImpl});
  return createHeldPress({find: page => submitOf(page, {client, extensionDir: EXTENSION_DIR}), confirm: (page, frame, was) => confirmationOf(page, frame, {client, was}), report: (job, step) => post(fetchImpl, site, token, 'press', {job, ...step}), reserve: (job, attempt) => post(fetchImpl, site, token, 'reserve', {job, attempt}), egress, log, tell: (_job, step) => log('held form: the person\'s Submit', step)});
}

// Pure: one press of a form (the night's first list, or a Fill again: the site counts its `turn` up). The container fills each press once, whatever the site
// answers, so a stale or wrong list of waiting forms fills nothing (PR #1455's image check: j1 six times).
export const pressOf = job => `${job.id}:${Number(job.turn) || 0}`;
export const NIGHT_FAILED = 'the night could not start';   // the word the card shows beside "could not fill"; the error itself stays in the container's /state and log
// clean-code-ok: Why (1 Nov 2026, rs 5a/6): a pure move from hosted/ (never checked) into desktop/; splitting this function is its own change, not part of the move.
async function fillAll({told, batch, chromium, site, token, fetchImpl, log, fillSeconds, extraArgs, launchOptions, held, record, settleMs, takePauses, press = null}) {
  // Why (23 Dec 2026, A219 and A249): a question the stand-in does not answer looks like the page's fault (no page kind: "no form"; no menu choice: "no option matched"), so the night answers as the person's computer does.
  const {answeringFor} = await import('./night-answering.mjs');
  const standIn = await createStandIn(batch, {...await answeringFor({batch, site, token, fetchImpl}), log});
  let profile = '', context = null;
  try { ({context, profile} = await openNightBrowser({chromium, standIn, extensionDir: EXTENSION_DIR, extraArgs, launchOptions})); }
  catch (error) { await standIn.close().catch(() => {}); throw error; }   // a setup that fails closes what it opened (the browser and profile: night-browser.mjs; the stand-in here), so the process can end
  const guard = press ? await net(context, {allow: press.allow, stay: true}) : await net(context);   // `press`: a held run only, and then only the person's own (held-press.mjs)
  if (press) { context.on('response', press.answered); context.on('requestfailed', press.failed); }
  // PAGES: no page of a night is ever closed (owner, 16 Dec 2026: "kill, don't close"): a closing page runs pagehide, where a beacon slipped past the net about 1 in 60.
  // The night ends by a kill instead (night-browser.mjs endNight). Bounded: a batch holds at most 15 jobs (jobadabra-web api/ready.js MAX_JOBS) and a run 3 h, so a
  // night keeps at most about 15 pages open besides the held forms.
  const close = async () => { await endNight(context, profile); await standIn.close().catch(() => {}); };
  // The night's forms in a line (owner, 18 Oct 2026): after each form the night is read again, and a form a Fill again added since joins the end of the line.
  const {checkOn} = await import('./held-send.mjs'), judging = siteClient({site, token, fetchImpl});   // loaded here: a readiness night needs neither
  const nights = new Map();   // job id -> what the morning replays (its role and AI answers), also for the container's own /handoff (main.mjs)
  const line = [...batch.jobs], taken = new Set();   // taken: the presses this night already filled (the floor in moreFor)
  while (line.length) {
    const job = line.shift();
    taken.add(pressOf(job));
    standIn.reset(job.url);
    held.delete(job.id);   // filled again: its earlier tab is no longer held, and stays open (see PAGES above)
    const onStep = stepper({fetchImpl, site, token, job: job.id, takes: true, pauses: takePauses});
    const done = await fillJob({context, standIn, job, fillSeconds, onStep, settleMs, checkOn: page => checkOn(page, {client: judging, extensionDir: EXTENSION_DIR}), ...(record ? {record} : {})}).catch(error => ({state: 'failed', wall: error instanceof NotTaken ? SITE_SILENT : 'error', filled: 0, left: 0, humanCheck: false, ms: 0, page: null, video: null, error: String(error).slice(0, 80)}));
    if (done.stopped) {   // the owner stopped it: nothing is reported (the site already put the row back), its video goes (its tab stays: PAGES above)
      told.add(job.id); discard(done.video?.path);
      log('job stopped', {id: job.id});
      if (!await moreFor(line)) break;
      continue;
    }
    if (done.page && ['prepared', 'partial'].includes(done.state)) { held.set(job.id, done.page); await press?.hold(job.id, done.page, read => sendHandoff(fetchImpl, site, token, job.id, done.page, read, nights.get(job.id))); if (done.humanCheck) await press?.checkStands(done.page); }   // only a filled form is worth holding (PAGES above)
    const usd = standIn.outcome(job.url)?.usd || 0;
    const video = await sendVideo(fetchImpl, site, token, job.id, done.video);   // before the result: the last result ends the night, and its token with it
    const night = {role: standIn.role(job.url), answers: standIn.said(job.url), open: done.open || []};
    nights.set(job.id, night);
    const handoff = held.has(job.id) ? await sendHandoff(fetchImpl, site, token, job.id, done.page, undefined, night) : 0;   // likewise before the result
    const answer = await post(fetchImpl, site, token, 'result', {job: job.id, state: done.state, filled: done.filled, left: done.left, empty: (done.open || []).map(each => each.label), gaps: done.gaps, humanCheck: done.humanCheck, wall: done.wall, ms: done.ms, costMicro: costMicro(done.ms, usd)}).catch(error => { if (done.wall === SITE_SILENT) return {}; throw error; });   // still silent: the night's next read decides whether it goes on
    told.add(job.id);
    log('job', jobLine({id: job.id, done, blocked: guard.blocked.length, video, handoff}));
    if (answer.stop) { log('stopped by the Worker (cost cap or finished)'); break; }
    if (!await moreFor(line)) break;
  }
  return {held, context, guard, standIn, nights, press, close};

  // Reads the night again: forms queued since join the line. -> false when the night is over (its token refused: finished or stopped by the owner).
  async function moreFor(queue) {
    const again = await post(fetchImpl, site, token, 'batch').catch(() => ({}));
    if (again.ok === false || again.error || again.stop) return false;
    if (again.line !== true) return false;   // a site from before the line returns every form, not only those waiting: the night is its first list
    for (const next of again.jobs || []) {
      if (queue.some(each => each.id === next.id)) continue;
      if (taken.has(pressOf(next))) { log('press already filled', {id: next.id}); continue; }   // a stale answer never refills a form
      standIn.add(next); queue.push(next);
    }
    return true;
  }
}

/** Our server may not work on this form: the site did not say that it has the job. */
export class NotTaken extends Error {}
/** The one word for it in the form's result: our site was the cause and no page was opened, so the job can be tried again (jobadabra-web shared/cloud-health.js counts it apart). */
export const SITE_SILENT = 'site_silent';
const TAKE_PAUSES_MS = [2000, 4000, 8000, 16000], TAKE_ANSWER_MS = 8000;   // asked for about 30 s: a short hiccup of our site costs no form; each ask waits this long at most
const pause = ms => new Promise(done => { setTimeout(done, ms); });

/**
 * The live line of one form: its step sent to the site when it changes or every 10 s, never page text. -> onStep(step, n): true when the owner stopped this form, or the person's computer has the job.
 * `takes`: a run that fills. Its first step takes the job (the site's lock, jobadabra-web api/ready-turn.js serverStep), so no form is opened without the site's yes: no answer is asked again for about 30 s, then throws NotTaken.
 * Why (23 Dec 2026, one owner per application 3/4): a lost answer read as "go on", so a server could fill a form the person's computer was filling too.
 */
export function stepper({fetchImpl, site, token, job, now = Date.now, takes = false, pauses = TAKE_PAUSES_MS}) {
  let last = '', at = 0, taken = !takes;
  const say = (step, n, signal) => post(fetchImpl, site, token, 'progress', {job, step, ...(n == null ? {} : {n})}, signal).catch(() => ({}));
  async function take(step, n) {
    for (const wait of [0, ...pauses]) {
      if (wait) await pause(wait);
      const answer = await say(step, n, AbortSignal.timeout(TAKE_ANSWER_MS));
      if (answer.ok === true || answer.error === 'unauthorized') return answer;
    }
    throw new NotTaken('the site did not answer who has this job');
  }
  return async (step, n = null) => {
    if (`${step}:${n}` === last && now() - at < 10000) return false;
    last = `${step}:${n}`; at = now();
    const answer = await (taken ? say(step, n) : take(step, n));
    taken = true;
    return answer.stop === true || answer.error === 'unauthorized';   // stopped, or the night is over (its token refused)
  };
}
