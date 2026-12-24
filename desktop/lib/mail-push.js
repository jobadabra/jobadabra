// A new reply shows about a minute after it arrives, while the app is open: Google tells our site that the mailbox changed (jobadabra-web api/gmail-push.js), this file asks the site every 30 seconds
// whether it did, reads Gmail's own list of what arrived (ids and tabs, no mail), and starts the ordinary Gmail check when something may be for the person.
// Why (owner, 23 Dec 2026, via coordinator 27): "we got an email from Truto that they enabled push emails.. Pleas let's implement it". Each read of the list is charged, so changes are collected for 20 seconds, two reads are
// at least 2 minutes apart, half an hour after 40 in a day, and the site refuses the 61st. Nothing is asked while no application was sent, Gmail checks are off or Gmail is not connected.
// Invariants:
//   - it only ADDS checks: the two daily ones and the one after a send (lib/mail-after-send.js) go on, so a push that never comes loses nothing;
//   - the Truto tenant is the credential: only ever in a request's body to our site, never in a log, a setting or an answer; the setting keeps a digest of the account, never its id;
//   - an answer it cannot read starts one ordinary check, never a second try; a failed check is not repeated here (the daily one looks back far enough);
//   - never in a demo or a twin. Guard: test/unit/main/mail-push.test.js.
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import {cadence} from './cadence.js';
import {siteHeaders} from './device-secret.js';
import {trutoSecrets} from './gmail-truto.js';
import {read as readKeychain} from './keychain.js';
import {log as appLog} from './log.js';
import {installKey, SITE_BASE, SLOW_MS} from './notify-channel.js';
import {isTwin} from './twin.js';
import * as viewCache from './view-cache.js';

const SECOND = 1000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE;
export const COLLECT_MS = 20 * SECOND, GAP_MS = 2 * MINUTE, MANY = 40, MANY_GAP_MS = 30 * MINUTE, LOOK_MS = 30 * SECOND, READY_MS = 5 * MINUTE, OFF_MS = HOUR, BEFORE_MS = 2 * MINUTE, COVERED_MS = 5 * MINUTE, LATE_MS = 65 * MINUTE, PAGES = 3;
// Gmail's own label ids for mail that is never an employer's answer to the person: the tabs of advertising, and what the person wrote, threw away or never got to see.
const ASIDE = new Set(['CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS', 'SPAM', 'TRASH', 'SENT', 'DRAFT']);

const MAILBOX = '/api/gmail/push', CHANGES = '/api/gmail/push/changes';   // docs/site-routes.json

let track = () => {}, active = null;
/** `fn(name, props)`: PostHog's track; called once at start (lib/telemetry-handlers.js). One event `mail_push` {result: checked | aside | failed | missed, secs, mails}: fixed words and counts only. */
export const startMailPushCounts = fn => { track = fn; };
const count = value => Math.max(0, Math.min(9999, Math.round(Number(value)) || 0));
const tell = (result, secs = 0, mails = 0) => track('mail_push', {result, secs: count(secs), mails: count(mails)});

/** Gmail's change numbers grow and are longer than a JavaScript number may be: compared as digits. */
export const newer = (one, than) => one.length > than.length || (one.length === than.length && one > than);

/** What arrived, from Gmail's list as Truto hands it on -> {mails: [{id, aside}], next} or null when it has no shape we know. A mail without its labels counts as one for the person. */
export function arrived(answer) {
  const rows = [answer?.result, answer?.history, answer?.data, answer?.result?.history, answer?.data?.history].find(Array.isArray);
  const empty = !rows && [answer, answer?.result, answer?.data].some(part => part && typeof part === 'object' && /^\d+$/.test(String(part.historyId ?? '')));   // Gmail leaves the list out when nothing arrived
  if (!rows && !empty) return null;
  const mails = new Map();
  for (const message of (rows || []).flatMap(row => row?.messagesAdded?.map(added => added?.message) || row?.messages || [])) {
    if (message?.id) mails.set(message.id, {id: message.id, aside: (message.labelIds || []).some(label => ASIDE.has(label))});
  }
  return {mails: [...mails.values()], next: answer.next_cursor || answer.nextPageToken || answer.result?.nextPageToken || ''};
}

/** When the list may be read next (ms), for a change first seen at `since`. */
export function readAt(since, {readAt: last = 0, day = '', reads = 0} = {}, now) {
  const today = day === new Date(now).toISOString().slice(0, 10) ? reads : 0;
  return Math.max(since + COLLECT_MS, last + (today >= MANY ? MANY_GAP_MS : GAP_MS));
}

/** One request to the site -> {status, ...its answer}; status 0 with `why` (no key | TimeoutError | another error's name) when it could not be asked. */
async function askSite(storage, method, route, body, fetcher = globalThis.fetch) {
  const key = installKey(storage);
  if (!key) return {status: 0, why: 'no key'};
  try {
    const response = await fetcher(`${SITE_BASE}${route}`, {method, signal: AbortSignal.timeout(SLOW_MS * 2), headers: {...siteHeaders(storage, key), ...(body ? {'content-type': 'application/json'} : {})}, ...(body ? {body: JSON.stringify(body)} : {})});
    return {...await response.json().catch(() => ({})), status: response.status};
  } catch (error) { return {status: 0, why: String(error?.cause?.code || error?.name || 'error').slice(0, 40)}; }
}

/** An application was sent, so an answer may come; also when the app cannot tell (no saved list yet). */
function awaits(storage) {
  const jobs = viewCache.recall(storage, 'jobs')?.result?.jobs;
  return !jobs || jobs.some(job => job.status === 'applied') || !!storage.settings().sentJobs?.length;
}

/** The app's own parts for startMailPush: the ordinary Gmail check from a given moment, whether anything runs or waits, and the last check that ended. */
export const mailPushParts = (storage, {pipeline, log, notionGate}) => ({
  check: since => pipeline.checkMail(storage, log, 'schedule', {since}),
  busy: () => !!pipeline.running() || pipeline.queued().length > 0,
  tracking: () => notionGate.tracking(storage),
  lastFound: () => mailsOf(pipeline.runs(storage).find(run => run.kind === 'mail')),
  twin: isTwin,
});
const mailsOf = run => Number(/Mail: (\d+) new/.exec(run?.summary || '')?.[1] || 0);

/**
 * check(since ms) -> {ok, run}; busy(); tracking(); lastFound() -> how many mails the last check found; readItem(service); ask(method, route, body) -> {status, ...}. -> {stop, forget}
 */
export function startMailPush(storage, {check, busy, tracking = () => true, lastFound = () => 0, awaiting = () => awaits(storage), readItem = service => readKeychain(service, {exec: execFileSync}) || '', twin = () => false, clock = Date.now, log = appLog,
  ask = (method, route, body) => askSite(storage, method, route, body), timers = {set: (fn, ms) => setTimeout(fn, ms), clear: id => clearTimeout(id)}}) {
  if (twin()) return {stop() {}, forget: async () => {}};
  let timer = null, stopped = false, silent = false, said = '', ready = null, pending = null, suspect = null, registering = null, gone = 0, okBefore = storage.settings().lastMailOkAt || '';
  const kept = () => storage.settings().mailPush || {};
  const keep = patch => storage.saveSettings({mailPush: {...kept(), ...patch}});
  const say = (text, fields) => { if (text !== said) log('mail', `push: ${text}`, fields); said = text; };   // a state is said once, not every 30 seconds
  const again = ms => { timers.clear(timer); if (!stopped) timer = timers.set(run, ms); };

  // The secret store and the saved job list are read every 5 minutes, not at every look.
  function readiness(now) {
    if (ready && now - ready.at < READY_MS) return ready;
    const settings = storage.settings();
    const on = settings.setupDone && !settings.cloud?.repo && cadence(settings).mail && tracking() && awaiting();
    const {GMAIL_TRUTO_TENANT: tenant = '', GMAIL_TRUTO_ACCOUNT: account = ''} = on ? trutoSecrets(readItem) : {};
    ready = {at: now, tenant, account, box: account && crypto.createHash('sha256').update(account).digest('hex').slice(0, 16)};
    return ready;
  }

  async function run() {
    let next = LOOK_MS;
    try { next = await look(clock()); } catch (error) { log('mail', `push: a look failed: ${String(error?.message || error).slice(0, 120)}`); }
    again(next);
  }

  /** The site forgets the mailbox. Owed until it says so: a failed one is asked again every 5 minutes, also after a restart (the site needs only the app's key, not the Gmail connection). */
  async function sayGoodbye() {
    keep({owed: true});
    const {status} = await ask('DELETE', MAILBOX);
    say(status === 200 ? 'the mailbox was forgotten at the site' : 'the site has not forgotten the mailbox yet', {status});
    if (status === 200) keep({box: '', history: '', owed: false});
    return status === 200;
  }

  async function register({tenant, account, box}, every) {
    const before = gone;
    registering = ask('POST', MAILBOX, {tenant, account});
    const done = await registering;
    registering = null;
    if (gone !== before) return READY_MS;   // disconnected meanwhile: forget() waited for this answer and says goodbye after it
    say(done.status === 200 ? 'this mailbox is registered' : 'this mailbox was not registered', {status: done.status});
    if (done.status !== 200) return OFF_MS;
    pending = null;
    keep({box, history: ''});   // the numbers of another mailbox, or from before a long pause, say nothing here
    return every;
  }

  async function look(now) {
    if (kept().owed && !await sayGoodbye()) return READY_MS;
    const mailbox = readiness(now), before = gone;
    if (!mailbox.tenant) return READY_MS;
    const site = await ask('GET', MAILBOX);
    if (stopped) return OFF_MS;
    if (gone !== before) return READY_MS;
    if (site.status !== 200) { silent = true; say('the site did not answer', {status: site.status, ...(site.why ? {why: site.why} : {})}); return site.status >= 400 && site.status < 500 ? OFF_MS : LOOK_MS; }   // a refusal does not change in 30 seconds
    if (silent) { silent = false; say('the site answers again', {working: !!site.working}); }   // Why (24 Dec 2026, the owner's first hour with it): one failed look after a start read as "broken", since nothing said that the next one worked
    if (!site.on) { say('off for this installation'); return OFF_MS; }
    const every = Math.max(LOOK_MS, Math.min(HOUR, (Number(site.every) || 0) * SECOND));
    if (!site.known || kept().box !== mailbox.box) return register(mailbox, every);
    judgeMissed(site, now);
    const history = String(site.history || '');
    if (!/^\d+$/.test(history)) return every;
    if (!kept().history) { keep({history}); say('listening', {working: !!site.working}); return every; }
    if (!newer(history, kept().history)) return every;
    const at = Math.min(now, Date.parse(site.at) || now);
    pending ||= {at};
    const due = readAt(pending.at, kept(), now);
    if (now < due) return Math.max(SECOND, Math.min(every, due - now));
    if (busy()) return LOOK_MS;
    if (Date.parse(storage.settings().lastMailOkAt || 0) - COVERED_MS >= at) { keep({history}); pending = null; return every; }   // a check that began after the change has read it
    await read(history, now);
    return every;
  }

  /** One charged read of the list, counted -> {mails, next} | {unclear} (a shape or a refusal we do not know: 404 is a number too old for Gmail) | {again: true}: not read, the change stays for the next look. */
  async function listOnce(now, page) {
    const {tenant, account} = ready, before = gone, today = new Date(now).toISOString().slice(0, 10);
    const answer = await ask('POST', CHANGES, {tenant, account, start: kept().history, ...(page ? {page} : {})});
    keep({readAt: now, day: today, reads: (kept().day === today ? kept().reads || 0 : 0) + 1});
    if (gone !== before) return {again: true};   // disconnected meanwhile: nothing to check
    if (answer.limit) { say('the reads of today are used up'); keep({readAt: Date.parse(`${today}T00:00:00Z`) + 24 * HOUR - GAP_MS}); return {again: true}; }
    if (answer.off || !answer.status || answer.status >= 500) { log('mail', 'push: the list was not read', {status: answer.status, off: !!answer.off}); return {again: true}; }
    if (answer.status !== 200) return {unclear: `status ${answer.status}`};
    return arrived(answer) || {unclear: `no known shape (${Object.keys(answer).filter(key => /^[a-z_A-Z]{1,30}$/.test(key)).slice(0, 8).join(', ')})`};
  }

  /** The list up to the first mail for the person, a few pages at most -> {mails, page: more is left, unclear, again}. */
  async function list(now) {
    let mails = [], page = '';
    for (let pages = 0; pages < PAGES; pages++) {
      const found = await listOnce(now, page);
      if (found.again || found.unclear) return {...found, mails};
      mails = mails.concat(found.mails);
      page = found.next;
      if (!page || mails.some(mail => !mail.aside)) break;
    }
    return {mails, page};
  }

  /** Reads what arrived since the last number, and checks the mail when something may be for the person. */
  async function read(history, now) {
    const {at} = pending, {mails, page, unclear, again: later} = await list(now);
    if (later) return;
    const forPerson = mails.filter(mail => !mail.aside).length;
    keep({history});
    pending = null;
    if (!unclear && !page && !forPerson) { log('mail', 'push: nothing for the person', {aside: mails.length}); tell('aside', 0, mails.length); return; }
    if (stopped) return;
    const {ok, run: done} = await Promise.resolve(check(at - BEFORE_MS)).catch(error => ({ok: false, run: {summary: String(error?.message || error).slice(0, 120)}}));
    okBefore = storage.settings().lastMailOkAt || '';
    const seconds = Math.round((clock() - at) / SECOND);
    log('mail', 'push: checked', {ok: !!ok, seconds, arrived: mails.length, forPerson, read: mailsOf(done), recorded: (done?.updates || []).length, cost: /\(\$[\d.]+\)/.exec(done?.summary || '')?.[0] || '', ...(unclear ? {unclear} : {})});
    tell(ok ? 'checked' : 'failed', seconds, mailsOf(done));
  }

  // A usual check found mail that no push announced: told once, an hour later (Truto may be late that long), only when pushes should have come.
  function judgeMissed(site, now) {
    const ok = storage.settings().lastMailOkAt || '';
    if (ok !== okBefore) {
      if (okBefore && site.working && lastFound() > 0) suspect ||= {since: okBefore, judge: now + LATE_MS, mails: lastFound()};
      okBefore = ok;
    }
    if (!suspect || now < suspect.judge) return;
    if (site.working && !(Date.parse(site.at) >= Date.parse(suspect.since))) { log('mail', 'push: a usual check found mail that no push announced', {mails: suspect.mails}); tell('missed', 0, suspect.mails); }
    suspect = null;
  }

  again(LOOK_MS);   // after the start's own due check has queued
  active = {
    stop() { stopped = true; timers.clear(timer); if (active === this) active = null; },
    /** Gmail is being disconnected: the site stops Google's messages and forgets the mailbox. A site that does not answer never refuses the Disconnect. */
    async forget() {
      gone++;   // a look on its way ends at its next answer
      pending = suspect = null;
      ready = {at: clock(), tenant: ''};   // the keys are still here until the Disconnect ends: no look may register the mailbox again meanwhile
      const onItsWay = registering;
      await onItsWay;   // a goodbye that overtakes it would leave the mailbox registered
      if (onItsWay || kept().box || kept().owed) await sayGoodbye();
    },
  };
  return active;
}
/** Called before Gmail is disconnected (lib/gmail-imap-handlers.js); nothing where no push was started. */
export const forgetMailPush = () => Promise.resolve(active?.forget()).catch(() => {});
