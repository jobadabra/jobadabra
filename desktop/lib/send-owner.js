// One owner per application and one Send (spec jobadabra-web docs/superpowers/specs/2026-12-23-one-owner-per-application-design.md, 2/4): the computer's side of the site's lock, POST /api/ready/lock.
// With Always on, this computer takes a job when it starts to fill it, renews that while the app is open, and asks before every Send; without an answer the Send waits (owner, 23 Dec 2026: "Yes, both rules").
// Invariants: a turn is opaque, handed back as it came; no Send goes out without the site's permit; how a Send ended is told until the site has heard it, also after a restart (an answer it refuses as still on its way, for a day); only a job's code leaves the computer.
// Without Always on nothing here calls the site. Guard: test/guards/safety/one-send-asks-first.test.js.
import {createHash} from 'node:crypto';
import {realInstall} from './cloud-on.js';
import {mayRun} from './hosted-search.js';
import {jobCode} from './job-code.js';
import {log as appLog} from './log.js';
import {heldDone, lock} from './ready-site.js';
import {UNKNOWN} from './after-send.js';

const MAX_OWED = 500;
const QUIET_MS = 20_000;   // after no answer, Full automation's next look (every few seconds) does not ask again before this; the person's own press always asks
const GIVE_UP_MS = 24 * 60 * 60_000;   // an answer the site still refuses as `sending` after this long is dropped: past any hold it keeps; the job stays "sent?" there, the safe side
const ENDS_HERE = new Set(['stopped', 'cancelled']);   // words-ok: our own hand-off reason ids
const NOT_OUT = new Set(['person_not_sent', 'not_taken']);

/** Always on, on our servers, or not known yet since an import (1 Jan 2027: the Send then asked nobody while our server could be sending the same job): only then can another machine hold it. The person's own GitHub never sends an application to our servers (lib/cloud-on.js). */
const alwaysOn = storage => typeof storage?.settings === 'function' && realInstall() && !storage.settings()?.cloud?.repo && mayRun(storage);
/** Always on was turned off, but a run handed over before still has this job. */
const stillThere = (storage, job) => typeof storage?.settings === 'function' && realInstall() && (storage.settings()?.cloudRuns?.entries || []).some(entry => entry.jobs?.some(each => each.code === job));

/** The site's name of this session's Send: the same one after a lost answer or a restart, a new one after the person's "It was not sent". */
export function attemptOf({session, notSentAt = 0}) {
  const hex = createHash('sha256').update(`${session}:${notSentAt || 0}`).digest('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join('-');
}

/** How the Send of this saved run ended, in the site's words; '' while it has not. */
export function endWord(state) {
  if (!state?.siteAttempt) return '';
  if (state.state === 'receipt_confirmed') return 'confirmed';
  if (state.state !== 'needs_user_handoff') return '';
  if (state.reason === UNKNOWN) return state.afterPress === 'moved' ? 'moved_on' : state.afterPress ? 'form_open' : 'no_word';
  return state.refusedPress && !state.attempt ? 'not_taken' : '';
}

/** `site(storage, body)`: the route; `letGo(storage, job)`: our server closes the form it holds open for the person; `on(storage)`: Always on. */
export function createSendOwner(storage, {site = lock, letGo = (from, job) => heldDone(from, job, 'kept'), on = alwaysOn, there = stillThere, now = Date.now, log = appLog} = {}) {
  const turns = new Map(), told = new Set();   // job -> its turn; the words already in line
  const heldUntil = new Map();   // an answer the site refused while that Send was on its way -> not told again before this, except by the minute's round or the person's press
  let quietUntil = 0, flushing = null;
  const asks = job => on(storage) || there(storage, job);
  const owed = () => storage.settings().sendWords || [];
  const stillSending = job => owed().some(each => each.job === job && heldUntil.has(JSON.stringify(each)));
  const say = body => Promise.resolve().then(() => site(storage, body)).catch(() => ({ok: false}));
  const answered = got => got.ok || [400, 409].includes(got.status);   // anything else (no network, a 401, a 404, a 5xx) is no answer

  async function take(job) {
    const got = await say({do: 'take', job});
    if (got.ok) { turns.set(job, got.turn); return ''; }
    turns.delete(job);
    return got.status !== 409 ? 'silent' : got.error === 'server' ? 'server' : 'sent';   // `sending`: our server's press is on its way
  }
  async function permit(job, attempt, person) {
    for (let tries = 0; tries < 2; tries++) {
      if (!turns.has(job)) { const refused = await take(job); if (refused) return refused; }
      const got = await say({do: 'send', job, turn: turns.get(job), attempt, ...(person ? {person: true} : {})});
      if (got.ok) return '';
      if (got.status !== 409) return 'silent';
      if (got.error !== 'old_turn') return NOT_OUT.has(got.sent?.ended) || got.sent?.state === 'not_submitted' ? 'person' : 'sent';
      turns.delete(job);   // our server had it meanwhile (a sleep, no network): taken again only when it let go
    }
    return 'server';
  }
  /**
   * Asked right before a Send. `person`: their own press. -> {ok: true, attempt} (attempt '': nobody had to be asked), or {ok: false, why}:
   * 'silent' no answer, the Send waits · 'server' our server is working on it · 'sent' it may have gone out already · 'person' only the person's own Send may follow.
   */
  async function ask(url, attempt, {person = false} = {}) {
    const job = jobCode(url);
    if (!asks(job)) return {ok: true, attempt: ''};
    if (!person && now() < quietUntil) return {ok: false, why: 'silent'};
    await flush(person);   // the site knows how the last one ended, and the person's "No", before it is asked again
    const waiting = owed().some(each => each.job === job);   // what the person said of the last Send is not heard yet: no new one, also not by their own press
    let why = waiting ? 'silent' : await permit(job, attempt, person);
    // The person sends the form they see here: the copy our server keeps open for them closes, and the job is taken once more.
    if (why === 'server' && person && (await Promise.resolve(letGo(storage, job)).catch(() => null))?.ok) why = await permit(job, attempt, person);
    if (!(waiting && stillSending(job))) quietUntil = why === 'silent' ? now() + QUIET_MS : 0;   // the site answers: other jobs are not slowed
    if (why) log('apply', 'the site gave no permit to send', {job, why, person});
    if (!why) for (const key of told) if (key.includes(attempt)) told.delete(key);   // the same attempt may go again after `not_taken`, and ends again
    return why ? {ok: false, why} : {ok: true, attempt};
  }

  /** The person's "No" about `job` is no longer what they say: a newer word took its place. */
  function dropNo(job) {
    const left = owed().filter(each => !(each.job === job && each.do === 'answer' && each.sent === false));
    if (left.length !== owed().length) storage.saveSettings({sendWords: left});
  }
  function owe(job, body) {
    const key = JSON.stringify(body);
    if (told.has(key)) return;
    told.add(key);
    if (body.ended === 'confirmed' || body.sent === true) dropNo(job);   // it did go
    const all = [...owed(), body];
    if (all.length > MAX_OWED) log('apply', 'too many words owed to the site: the oldest are dropped', {dropped: all.length - MAX_OWED});
    storage.saveSettings({sendWords: all.slice(-MAX_OWED)});
    flush();
  }
  /**
   * Tells the site everything it has not heard, in order. Kept until it answers. An answer refused with `sending` was not recorded: it stays for the next round and holds back nothing behind it,
   * also not the "told" of its own job, which may be what settles it.
   */
  function flush(again = false) {
    flushing ||= (async () => {
      const held = new Set(again ? [] : [...heldUntil].filter(([, until]) => now() < until).map(([key]) => key));
      for (;;) {
        const next = owed().find(each => !held.has(JSON.stringify(each)));
        if (!next) return;
        const key = JSON.stringify(next), got = await say(next);
        if (!answered(got)) return heldUntil.clear();   // silent: the pause for every job takes over
        if (next.do === 'answer' && got.status === 409 && got.error === 'sending') {
          if (Number.isFinite(next.at) && !(now() - next.at > GIVE_UP_MS)) { held.add(key); heldUntil.set(key, now() + QUIET_MS); continue; }   // no time on it: its age is unknown, given up
          log('apply', 'the site still called that Send on its way after a day: your answer is given up', {job: next.job, sent: next.sent});
        }
        heldUntil.delete(key);
        storage.saveSettings({sendWords: owed().filter(each => JSON.stringify(each) !== key)});
      }
    })().catch(error => log('apply', 'how a Send ended was not told, asked again', {error: String(error?.message || error).slice(0, 120)})).finally(() => { flushing = null; });
    return flushing;
  }
  /** How the Send `attempt` ended (`endWord`). */
  const tell = (url, attempt, ended) => { const job = jobCode(url); if (attempt && ended) owe(job, {do: 'told', job, attempt, ended}); };
  /** The person's "It was not sent". */
  const saidNo = (url, at) => { const job = jobCode(url); if (asks(job)) owe(job, {do: 'answer', job, sent: false, at}); };
  const inChrome = () => storage?.settings?.()?.chromeSends || {};
  /**
   * The person's Submit in their own Chrome cannot be held back, so the site is told at once, or when it is back: from then on nobody else sends the job, also while no confirmation came. `press` names it: {session, press}.
   * A second press while the first is still open is the same Send to the site.
   */
  function chromePressed(url, {session, press}) {
    const job = jobCode(url);
    if (!asks(job) || inChrome()[job]) return;
    const attempt = attemptOf({session: `chrome:${session}`, notSentAt: press});
    storage.saveSettings({chromeSends: Object.fromEntries([...Object.entries(inChrome()), [job, attempt]].slice(-MAX_OWED))});
    dropNo(job);   // a newer Send: an old "No" told after it would call this one not sent
    owe(job, {do: 'told', job, attempt, ended: 'no_word'});
  }
  /** What settled that press: 'confirmed' (the page), 'yes' or 'no' (the person's answer, or the page's own refusal). Nothing when no press in Chrome is open: a hidden form's receipt marks a job Applied too, and its Send has its own words. */
  function chromeEnded(url, how) {
    const job = jobCode(url), {[job]: attempt, ...rest} = inChrome();
    if (!attempt) return;
    storage.saveSettings({chromeSends: rest});
    owe(job, how === 'confirmed' ? {do: 'told', job, attempt, ended: 'confirmed'} : {do: 'answer', job, sent: how === 'yes', at: now()});
  }
  /** This computer starts to fill the job: our server does not start it meanwhile. No answer is fine here: only the Send waits for one. */
  const hold = async url => { const job = jobCode(url); if (asks(job)) await take(job); };
  /** This computer is done with it, or hands it to our server. */
  async function give(url) {
    const job = jobCode(url), turn = turns.get(job);
    if (turn === undefined) return;
    turns.delete(job);
    await say({do: 'give', job, turn});
  }
  /** Every minute: what is owed is told, and each job held here is renewed; one somebody else took is no longer ours. */
  async function renew() {
    if (typeof storage?.settings !== 'function') return;
    if (owed().length) await flush(true);
    await Promise.all([...turns].map(async ([job, turn]) => { const got = await say({do: 'renew', job, turn}); if (got.status === 409 && turns.get(job) === turn) turns.delete(job); }));
  }
  /** After every save of a run: its Send's end is told, and a job that is over here is given back. */
  function saved(url, state) {
    tell(url, state.siteAttempt, endWord(state));
    if (state.state === 'receipt_confirmed' || (state.state === 'needs_user_handoff' && ENDS_HERE.has(state.reason))) give(url);
  }
  return {ask, tell, saidNo, chromePressed, chromeEnded, hold, give, renew, saved};
}

const owners = new WeakMap();
/** The app's one owner of turns, shared by the store and its timer. */
export const sendOwnerFor = storage => { if (!owners.has(storage)) owners.set(storage, createSendOwner(storage)); return owners.get(storage); };
