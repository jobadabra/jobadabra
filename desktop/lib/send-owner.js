// One owner per application and one Send (spec jobadabra-web docs/superpowers/specs/2026-12-23-one-owner-per-application-design.md, 2/4): the computer's side of the site's lock, POST /api/ready/lock.
// With Always on, this computer takes a job when it starts to fill it, renews that while the app is open, and asks before every Send; without an answer the Send waits (owner, 23 Dec 2026: "Yes, both rules").
// Invariants: a turn is opaque, handed back as it came; no Send goes out without the site's permit; how a Send ended is told until the site has heard it, also after a restart (an answer it refuses as still on its way, for a day); only a job's code leaves the computer.
// Without Always on nothing here calls the site. Guard: test/guards/safety/one-send-asks-first.test.js.
// With the account's copy on too (off in releases), this computer also says it is here each minute, and a Send names its job (the engine's url_key), so the copy holds one claim for it
// (jobadabra-web api/ready-handover.js). Contract agreed with that side, 31 Dec 2026. Guard: test/unit/main/send-owner-copy.test.js.
import {createHash} from 'node:crypto';
import {awakeSinceWake} from './awake.js';
import {realInstall} from './cloud-on.js';
import {mayRun} from './hosted-search.js';
import {jobCode} from './job-code.js';
import {log as appLog} from './log.js';
import {heldDone, lock} from './ready-site.js';
import * as storeConsent from './store-consent.js';
import {movedHere} from './store/device.js';
import {UNKNOWN} from './after-send.js';

// The engine's read is handed in by the app at start (lib/background-handlers.js): importing it here would be a cycle (arch-check).
let jobKey = async () => '';
/** `read(storage, url)` -> the job's one link key, '' when it has none. Until the app hands it in, no job can be named. */
export const bindJobKey = read => { jobKey = read; };
const MAX_OWED = 500;
const QUIET_MS = 20_000;   // after no answer, Full automation's next look (every few seconds) does not ask again before this; the person's own press always asks
const GIVE_UP_MS = 24 * 60 * 60_000;   // an answer the site still refuses as `sending` after this long is dropped: past any hold it keeps; the job stays "sent?" there, the safe side
const BLIND_MS = 10 * 60_000;   // how long a Send waits for the word on the account's copy before it may go as without one (silentAboutCopy)
const ENDS_HERE = new Set(['stopped', 'cancelled']);   // words-ok: our own hand-off reason ids
const NOT_OUT = new Set(['person_not_sent', 'not_taken']);
// The account moved and this computer is not signed in to it: nothing else refuses a take or a Send this way.
const signedOut = got => (got.status === 401 && got.error === 'signed out') || (got.status === 403 && got.error === 'other account');

/** Always on, on our servers, or not known yet since an import (1 Jan 2027: the Send then asked nobody while our server could be sending the same job): only then can another machine hold it. The person's own GitHub never sends an application to our servers (lib/cloud-on.js). */
const alwaysOn = storage => typeof storage?.settings === 'function' && realInstall() && !storage.settings()?.cloud?.repo && mayRun(storage);
/** This computer's data is on our servers: from then on our site is asked for every Send, Always on or off, and without an answer the Send waits (2 Jan 2027: with it off the
 * computer asked nobody, also when signed out). The site lets only a signed-in computer send (jobadabra-web api/ready-lock.js movedRefusal). Alone this does not stop two signed-in
 * computers from sending one job: that is the one Send record (the site's SEND_RECORD). */
export const movedInstall = (storage, real = realInstall) => typeof storage?.settings === 'function' && real() && movedHere(storage);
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

// The account's copy is for reading only (1 Jan 2027): it serves the iPhone, and a Send asks our site nothing more with a yes than without one. Off for good, the lists still sync (lib/store-run.js
// asks for the yes itself); the one record of Sends (spec 2027-01-01-one-send-record, part 6) takes this over and removes it. Only a test of the full use sets it. Guard: test/unit/main/send-reads-only.test.js.
export const SEND_COPY = {used: false};
const never = () => false;

/** `site(storage, body)`: the route; `letGo(storage, job)`: our server closes the form it holds open for the person; `on(storage)`: Always on; `copy(storage)`: the yes to the account's copy; `keyOf(storage, url)`: the job's one link key; `awake()`: not asleep. */
export function createSendOwner(storage, {site = lock, letGo = (from, job) => heldDone(from, job, 'kept'), on = alwaysOn, there = stillThere, moved = movedInstall, now = Date.now, log = appLog, sends = SEND_COPY.used,
  copy = sends ? storeConsent.agreed : never, learn = sends ? storeConsent.accountYes : async () => 'no', had = sends ? storeConsent.yesKept : never, enabled = sends ? () => storeConsent.storeOn() : never, keyOf = (from, url) => jobKey(from, url), awake = () => awakeSinceWake() > 0} = {}) {
  const turns = new Map(), told = new Set();   // job -> its turn; the words already in line
  const heldUntil = new Map();   // an answer the site refused while that Send was on its way -> not told again before this, except by the minute's round or the person's press
  let quietUntil = 0, flushing = null;
  const asks = job => on(storage) || moved(storage) || there(storage, job);
  const owed = () => storage.settings().sendWords || [];
  const stillSending = job => owed().some(each => each.job === job && heldUntil.has(JSON.stringify(each)));
  const say = body => Promise.resolve().then(() => site(storage, body)).catch(() => ({ok: false}));
  const answered = got => got.ok || [400, 409].includes(got.status);   // anything else (no network, a 401, a 404, a 5xx, 503 "later") is no answer
  /** 409 `sending`: that Send is too young to be told or answered about, so the word stays. The person's answer is given up after GIVE_UP_MS. */
  function tooSoon(word, got) {
    if (got.status !== 409 || got.error !== 'sending') return false;
    if (word.do !== 'answer' || (Number.isFinite(word.at) && !(now() - word.at > GIVE_UP_MS))) return true;   // an answer with no time on it: its age is unknown, given up
    log('apply', 'the site still called that Send on its way after a day: your answer is given up', {job: word.job, sent: word.sent});
    return false;
  }

  // Per job: its link key, and the claim the site made for an attempt. Kept across restarts, since how the Send ended needs both.
  const keys = () => (storage?.settings ? storage.settings().sendKeys : null) || {};
  const keep = (job, patch) => { const {[job]: was, ...rest} = keys(); storage.saveSettings({sendKeys: Object.fromEntries([...Object.entries(rest), [job, {...was, ...patch}]].slice(-MAX_OWED))}); };
  const naming = job => { const urlKey = copy(storage) && keys()[job]?.urlKey; return urlKey ? {urlKey} : {}; };
  /** The name a permit carries, remembered: whatever answers it, what follows names the job too, or its claim stays unproven and another computer's "No" could free it. */
  const permitName = (job, attempt) => { const name = naming(job); if (name.urlKey) keep(job, {named: attempt}); return name; };
  /** For how a Send ended: a job whose permit named it stays named, also after the switch is off. */
  const closing = job => { const kept = keys()[job]; return kept?.urlKey && (copy(storage) || kept.claim || kept.named) ? {urlKey: kept.urlKey} : {}; };
  /**
   * The link leaves while this computer may still send to the copy. After "Delete our copy of your data", or with Always on off, only with the word about the one Send whose own permit named the job
   * (the site knows it already, closes that claim and keeps nothing new): without it a sent application could be freed and sent again. Decided as each word leaves.
   */
  const mayName = () => on(storage) && (copy(storage) || (sends && !!(storage.settings().storeConsent?.yes && !storage.settings().storeConsent.owed)));
  const aboutNamed = word => { const kept = keys()[word.job]; return !!kept?.named && (word.attempt || kept.last) === kept.named; };
  const leaving = word => { if (mayName() || aboutNamed(word)) return word; const {urlKey: _link, chrome: _theirs, ...rest} = word; return rest; };
  /**
   * A computer with no yes of its own may belong to an account that has one: asked right before the Send (learn() asks only for such an account). -> '' the Send may go on, 'silent' it waits for now, 'person' only their own Send may go.
   * Why a limit (1 Jan 2027): the yes lives in another database than the Send's lock, and its outage alone must not hold a Send for good.
   * With a yes kept here, only the person's own press (`person`) goes after it: without the claim their other computer could apply a second time, and that cannot be undone.
   * A computer the site refuses ('refused') may stay refused: after that time Full automation stops waiting and hands the form to the person.
   */
  async function silentAboutCopy(job, person = false) {
    if (!on(storage) || copy(storage)) return '';
    const said = await Promise.resolve().then(() => learn(storage)).catch(() => 'silent'), since = keys()[job]?.blind;
    if (said !== 'silent' && said !== 'refused') { if (since) keep(job, {blind: 0}); return ''; }
    if (!since || now() < since) { keep(job, {blind: now()}); return 'silent'; }
    if (now() - since < BLIND_MS) return 'silent';
    if (!person && said === 'refused') return 'person';
    if (!person && had(storage)) return 'silent';
    log('apply', 'no word on the account\'s copy for 10 minutes, the Send goes as without one', {job, person});
    return '';
  }
  /** Finds the job's link key once. `wanted`: also before this computer knows of a yes. */
  async function named(url, wanted = false) {
    const job = jobCode(url);
    if (!(copy(storage) || wanted) || keys()[job]?.urlKey) return;
    const urlKey = await Promise.resolve().then(() => keyOf(storage, url)).catch(() => '');
    if (urlKey) keep(job, {urlKey});
  }

  async function take(job) {
    const got = await say({do: 'take', job});
    if (got.ok) { turns.set(job, got.turn); return ''; }
    turns.delete(job);
    return got.status !== 409 ? (signedOut(got) ? 'signed_out' : 'silent') : got.error === 'server' ? 'server' : 'sent';   // `sending`: our server's press is on its way
  }
  /** Why a Send that is taken is refused. Another computer of theirs pressed and never learned how it ended: this one asks "did it go?", and their answer names that attempt. */
  function refusal(job, sent) {
    if (sent?.other && sent.attempt) keep(job, {other: sent.attempt});
    return NOT_OUT.has(sent?.ended) || sent?.state === 'not_submitted' ? 'person' : 'sent';
  }
  // The attempts a permit was asked for and never answered: nothing was pressed for them, though the site may hold the job for one (a lost answer, a quit).
  const asking = (job, attempt, open) => keep(job, {asked: [...(keys()[job]?.asked || []).filter(one => one !== attempt), ...(open ? [attempt] : [])].slice(-20)});
  /** Which of those the refusal may be about: the one the site names as another computer's, or any while the Send it holds never ended. */
  const unpressed = (job, attempt, sent) => {
    // A press in their own Chrome that is still open holds the job by itself: the site may have dropped its word, so freeing ours could send it twice (Server store's read of #5584).
    if (inChrome()[job]) return [];
    const asked = (keys()[job]?.asked || []).filter(one => one !== attempt);
    return sent?.other ? asked.filter(one => one === sent.attempt) : sent?.ended ? [] : asked;
  };
  /**
   * Says that none of them went, each by its name, so it frees that attempt and no other. -> whether the site heard it all.
   * Why (1 Jan 2027, second read of #5584): such a hold refused every later press, and the "No" that followed named an older attempt, which the site drops: held for good.
   */
  async function notPressed(job, attempts) {
    for (const attempt of attempts) {
      if (!(await say({do: 'told', job, attempt, ended: 'not_taken', ...closing(job)})).ok) return false;
      asking(job, attempt);
    }
    return true;
  }
  // One permit of a job at a time: with two on their way, one refusal could call the other "not taken" just before it is permitted and pressed.
  const line = new Map();
  const permit = (job, attempt, person) => { const next = (line.get(job) || Promise.resolve()).then(() => permitInTurn(job, attempt, person)); line.set(job, next.catch(() => {})); return next; };
  /** One request for the permit of `attempt`, noted as asked until it is permitted: only then may Send be pressed for it. */
  async function request(job, attempt, person) {
    const name = permitName(job, attempt);
    asking(job, attempt, true);   // noted before the request: a quit while it is on its way leaves it noted too
    const got = await say({do: 'send', job, turn: turns.get(job), attempt, ...(person ? {person: true} : {}), ...name});
    if (got.ok) asking(job, attempt);
    return got;
  }
  function granted(job, attempt, claim) {
    if (claim) keep(job, {attempt, claim});
    keep(job, {last: attempt, denied: '', yes: false, other: '', ...(keys()[job]?.blind ? {blind: 0} : {})});   // a repeat permit names no claim: the kept one stays
    return '';
  }
  /** A refusal that may be about an attempt never pressed: says so, once. -> why the Send is refused, or null to ask again. */
  async function held(job, attempt, sent, freed) {
    const never = freed ? [] : unpressed(job, attempt, sent);
    if (!never.length) return refusal(job, sent);
    return await notPressed(job, never) ? null : 'silent';
  }
  async function permitInTurn(job, attempt, person) {
    let freed = false;
    for (let tries = 0; tries < 3; tries++) {
      if (!turns.has(job)) { const refused = await take(job); if (refused) return refused; }
      const got = await request(job, attempt, person);
      if (got.ok) return granted(job, attempt, got.claim);
      if (got.status !== 409) return signedOut(got) ? 'signed_out' : 'silent';
      if (got.error === 'old_turn') { turns.delete(job); continue; }   // our server had it meanwhile (a sleep, no network): taken again only when it let go
      const why = await held(job, attempt, got.sent, freed);
      if (why !== null) return why;
      freed = true;
    }
    return 'server';
  }
  /** Why an unheard word holds the Send. With the copy, one the site cannot take yet says that the Send may still be out. */
  const unheard = job => (copy(storage) && stillSending(job) ? 'sending' : 'silent');
  /** What keeps a Send back before the site is asked for a permit -> 'silent', 'person' (only their own Send), or '' for nothing. */
  async function holdsBack(url, job, person) {
    const blind = await silentAboutCopy(job, person);
    await named(url);
    // Without the job's name no claim is written, and another computer of this person could send it too: Full automation waits and looks again; the person's own press goes.
    const nameless = !person && copy(storage) && !keys()[job]?.urlKey;
    if (nameless) log('apply', 'the job could not be named to the site, the Send waits', {job});
    return nameless ? 'silent' : blind;
  }
  /**
   * Asked right before a Send. `person`: their own press. -> {ok: true, attempt} (attempt '': nobody had to be asked), or {ok: false, why}:
   * 'silent' no answer, the Send waits · 'signed_out' the account moved and this computer is not signed in · 'sending' their "No" waits because that Send may still be going out · 'server' our server is working on it · 'sent' it may have gone out already · 'person' only the person's own Send may follow.
   */
  async function ask(url, attempt, {person = false} = {}) {
    const job = jobCode(url);
    if (!asks(job)) return {ok: true, attempt: ''};
    if (!person && now() < quietUntil && quietUntil - now() <= QUIET_MS) return {ok: false, why: 'silent'};
    await flush(person);   // the site knows how the last one ended, and the person's "No", before it is asked again
    const held = await holdsBack(url, job, person);
    const waiting = owed().some(each => each.job === job);   // what the person said of the last Send is not heard yet: no new one, also not by their own press
    let why = held || (waiting ? unheard(job) : await permit(job, attempt, person));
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
  const looking = new Map();   // job -> the read of its link key for a press in Chrome: its words wait for it
  /**
   * The word as it leaves. A press in their own Chrome had no permit, so its link is added here, also to the "No" of a press the form refused:
   * without it the site's claim stays and the job is locked. null: the account's yes could not be asked, the word waits.
   */
  async function ready(word) {
    await looking.get(word.job);
    const kept = keys()[word.job];
    // A press in Chrome is marked so before its link is read; with no link the mark names nothing and stays here.
    // A word may carry its own link after this job's entry was dropped: its mark then stays.
    if (!kept?.urlKey && !word.urlKey) { const {chrome: _theirs, ...plain} = word; return leaving(plain); }
    if (!kept?.pressed || !kept.urlKey) return leaving(word);
    // A word is not held for good by a computer the site refuses: it then leaves as it is ('person').
    if (await silentAboutCopy(word.job) === 'silent') return null;
    if (word.urlKey || !mayName()) return leaving(word);
    if (word.attempt === kept.pressed) keep(word.job, {named: kept.pressed});   // the site claims the job for it: what follows names it
    return {...word, urlKey: kept.urlKey};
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
      const held = new Set(again ? [] : [...heldUntil].filter(([, until]) => now() < until).map(([key]) => key)), unasked = new Set();   // unasked: jobs whose words wait for the next round (the account's yes, or the site's "later")
      for (;;) {
        const next = owed().find(each => !unasked.has(each.job) && !held.has(JSON.stringify(each)));
        if (!next) return new Set(owed().map(each => JSON.stringify(each)));   // what this round has looked at
        const word = await ready(next), key = JSON.stringify(next);
        if (!word) { unasked.add(next.job); continue; }
        if (!owed().some(each => JSON.stringify(each) === key)) continue;   // dropped while it was being prepared (a newer Send)
        const got = await say(word);
        if (got.error === 'later') { unasked.add(next.job); continue; }   // the site could not write this job's claim: the others still go
        if (!answered(got)) return heldUntil.clear();   // silent: the pause for every job takes over
        if (tooSoon(next, got)) { held.add(key); heldUntil.set(key, now() + QUIET_MS); continue; }
        heldUntil.delete(key);
        storage.saveSettings({sendWords: owed().filter(each => JSON.stringify(each) !== key)});
      }
    })().catch(error => log('apply', 'how a Send ended was not told, asked again', {error: String(error?.message || error).slice(0, 120)})).then(looked => {
      flushing = null;
      // A word owed after the round's last look, before it counted as over, goes now and not at the next look.
      if (looked && owed().some(each => !looked.has(JSON.stringify(each)))) return flush();
    });
    return flushing;
  }
  // A batch names its jobs one after another: the site is asked about the account's yes once for all of them, not again for each (up to 8 s each while it is silent).
  let learnt = null;
  const learnOnce = () => {
    if (!learnt || now() - learnt.at >= 60_000) learnt = {at: now(), done: Promise.resolve().then(() => learn(storage)).catch(() => {})};
    return learnt.done;
  };
  /** The job's link key for a hand-over to our server, whose own Send claims the job by it: the value and the conditions of the lock calls (permitName). '' when it may not or cannot be named. */
  async function linkKey(url) {
    if (!on(storage)) return '';
    if (!copy(storage)) await learnOnce();   // the yes may have been given on another computer of the account
    await named(url);
    return mayName() ? naming(jobCode(url)).urlKey || '' : '';
  }
  /** How the Send `attempt` ended (`endWord`). */
  const tell = (url, attempt, ended) => {
    const job = jobCode(url), kept = keys()[job];
    if (attempt && ended) owe(job, {do: 'told', job, attempt, ended, ...closing(job), ...(kept?.claim && kept.attempt === attempt ? {claim: kept.claim} : {})});
  };
  // The person said "No" about a Send: which one is remembered, since a confirmation found later still wins at the site and must name it.
  const deny = (job, attempt, chrome, theirs = false) => { if (attempt) keep(job, {denied: attempt, chrome, yes: false, theirs}); };
  /**
   * The person's "It was not sent". `about`: the attempt they were asked about, the saved run's; else the last one permitted here. The answer names it:
   * without a name the site takes a "No" for whatever attempt it holds now, which may be one our server made since and that went out.
   */
  const saidNo = (url, at, about = '') => {
    const job = jobCode(url);
    if (!asks(job) || answeredTheirs(job, false, at)) return;
    const attempt = about || keys()[job]?.last;
    deny(job, attempt, false);
    owe(job, {do: 'answer', job, sent: false, at, ...(attempt ? {attempt} : {}), ...closing(job)});
  };
  /** The answer about another computer's Send, when that is what was asked. -> whether it was. */
  function answeredTheirs(job, sent, at) {
    const attempt = keys()[job]?.other;
    if (!attempt) return false;
    keep(job, {other: ''});
    if (!sent) deny(job, attempt, false, true);   // "I submitted it" may follow, and the later word wins
    owe(job, {do: 'answer', job, sent, at, attempt, ...closing(job)});
    return true;
  }
  // What names a denied Send again: its attempt, the job, its claim, and whether it was their own Chrome.
  const again = (job, kept) => ({attempt: kept.denied, ...(kept.chrome && kept.urlKey ? {chrome: true} : {}), ...closing(job), ...(kept.claim && kept.attempt === kept.denied ? {claim: kept.claim} : {})});
  /** "I submitted it" after their own "No": the site must not keep "not sent", or their Send on another computer would go. Once. */
  function lateYes(url) {
    const job = jobCode(url), kept = keys()[job];
    if (!kept?.denied || kept.yes) return;
    keep(job, {yes: true});
    owe(job, {do: 'answer', job, sent: true, at: now(), ...again(job, kept)});
  }
  /** A page confirmed a Send the person had answered "No" about. Once. */
  function lateConfirmed(url) {
    const job = jobCode(url), kept = keys()[job];
    if (!kept?.denied || kept.theirs) return;   // another computer's Send is theirs to report
    keep(job, {denied: ''});
    owe(job, {do: 'told', job, ended: 'confirmed', ...again(job, kept)});
  }
  const inChrome = () => storage?.settings?.()?.chromeSends || {};
  /**
   * The person's Submit in their own Chrome cannot be held back, so the site is told at once, or when it is back: from then on nobody else sends the job, also while no confirmation came. `press` names it: {session, press}.
   * A second press while the first is still open is the same Send to the site.
   */
  function chromePressed(url, {session, press}) {
    const job = jobCode(url);
    // Also with Always on off since, while a permit of this job was never answered: the site may still hold it, and that press must not be freed over.
    if (!(asks(job) || keys()[job]?.asked?.length) || inChrome()[job]) return;
    const attempt = attemptOf({session: `chrome:${session}`, notSentAt: press});
    storage.saveSettings({chromeSends: Object.fromEntries([...Object.entries(inChrome()), [job, attempt]].slice(-MAX_OWED))});
    dropNo(job);   // a newer Send: an old "No" told after it would call this one not sent
    if (copy(storage) || enabled()) {   // the account should know this job is being sent: its link is found before the word leaves
      keep(job, {pressed: attempt, last: attempt});
      looking.set(job, named(url, true));
    }
    owe(job, {do: 'told', job, attempt, ended: 'no_word'});   // kept at once; the person's press is never held
  }
  /** What settled that press: 'confirmed' (the page), 'yes' or 'no' (the person's answer, or the page's own refusal). Nothing when no press in Chrome is open: a hidden form's receipt marks a job Applied too, and its Send has its own words. */
  function chromeEnded(url, how) {
    const job = jobCode(url), {[job]: attempt, ...rest} = inChrome();
    if (!attempt) { if (how === 'confirmed') lateConfirmed(url); if (how === 'yes' && !answeredTheirs(job, true, now())) lateYes(url); return; }
    storage.saveSettings({chromeSends: rest});
    if (how === 'no') deny(job, attempt, true);
    // `chrome` with the job named: the site claims and ends it itself, since a press in Chrome asked for no permit.
    // Also while that link is still being read (`pressed`): ready() adds it before the word leaves.
    const mine = closing(job), marked = !!mine.urlKey || keys()[job]?.pressed === attempt, sent = {do: 'told', job, attempt, ended: 'confirmed', ...(marked ? {chrome: true, ...mine} : {})};
    if (how === 'confirmed') return owe(job, sent);
    owe(job, {do: 'answer', job, sent: how === 'yes', at: now(), attempt, ...mine});
    if (how === 'yes' && marked) owe(job, sent);
  }
  /** This computer starts to fill the job: our server does not start it meanwhile. No answer is fine here: only the Send waits for one. */
  const hold = async url => { const job = jobCode(url); if (asks(job)) await take(job); };
  /**
   * Asked before a start that did not come from this computer's own screens (the iPhone, which may have waited while this computer was off): takes the job and reads what the site knows.
   * -> '' (ours to fill, nothing sent) | 'sent' (it may have gone out already) | 'wait' (our server has it, or the site did not answer).
   */
  async function claimStart(url) {
    const job = jobCode(url);
    if (!asks(job)) return '';
    await flush(true);
    if (owed().some(each => each.job === job)) return 'wait';   // how its last Send ended is not heard yet
    const got = await say({do: 'take', job});
    if (!got.ok) { turns.delete(job); return 'wait'; }
    turns.set(job, got.turn);
    if (!got.sent || NOT_OUT.has(got.sent.ended) || got.sent.state === 'not_submitted') return '';
    await give(url);
    return 'sent';
  }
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
    if (owed().length) await flush();
    // Our server starts a job only while every computer of the account has been silent for 3 minutes: so never from a sleeping Mac (a dark wake runs timers), and a quit app says nothing.
    if (on(storage) && copy(storage) && awake()) await say({do: 'here'});
    await Promise.all([...turns].map(async ([job, turn]) => { const got = await say({do: 'renew', job, turn}); if (got.status === 409 && turns.get(job) === turn) turns.delete(job); }));
  }
  /** After every save of a run: its Send's end is told, and a job that is over here is given back. */
  function saved(url, state) {
    tell(url, state.siteAttempt, endWord(state));
    if (state.state === 'receipt_confirmed' || (state.state === 'needs_user_handoff' && ENDS_HERE.has(state.reason))) give(url);
  }
  return {ask, linkKey, tell, saidNo, lateConfirmed, chromePressed, chromeEnded, hold, claimStart, give, renew, saved};
}

const owners = new WeakMap();
/** The app's one owner of turns, shared by the store and its timer. */
export const sendOwnerFor = storage => { if (!owners.has(storage)) owners.set(storage, createSendOwner(storage)); return owners.get(storage); };
