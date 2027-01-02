// A scheduled run (Ready to send, Apply for me) handed to our servers when the computer leaves, and taken back when it returns (sa 10/10, plan docs/superpowers/plans/2026-12-13-scheduled-apply.md; the site's side:
// jobadabra-web api/ready-scheduled.js). Only the NEXT run of each schedule goes, with jobs whose stored check already puts them in it: nothing is drafted or checked on the way out.
// Invariants, for "never two applications for one job": a run is written down, and each Apply for me job marked `cloud` in the store (this computer never presses it, and a press on Apply is refused), BEFORE the site hears of it;
// one answer of the site decides who does a run (`POST takeback`: held false = the server never runs it, also not when the hand-over arrives late; held true = this computer never does); no answer = nobody here does it and the
// question is asked again; a run taken back is handed over again under a new name. Sending needs `allowed()` (the stored yes, Always on on our servers); taking back and collecting never do, so turning it off loses no result.
// Book: settings.cloudRuns {entries: [{run, kind, task, slot, at, state, waits?, back?, until?, jobs: [{code, url, title, company, session, stopped?, heard?, told?}]}], tries}. state: handing (no answer yet) | sent | free (the server gave it up, the jobs
// are being released) | held (the server does it: results are owed) | filled (forms our server filled, until its copy is deleted). No page text, answer or address is logged. Guard: test/guards/safety/cloud-runs.test.js.

import {sendHold} from './notion-sent-look.js';
import {createHeldCopies} from './held-copy.js';
import {fitBatch, sizeRefusal, withOwnAi} from './ready-batch.js';

const registry = new WeakMap();
/** The cloud runs of a store, or null (a test, the demo, a CLI session). */
export const cloudRunsOf = storage => registry.get(storage) || null;
/** Keeps the app's one hand-over object for `storage`, so cloudRunsOf finds it; -> `runs` itself. */
export const keepCloudRuns = (storage, runs) => { registry.set(storage, runs); return runs; };

export const START_AFTER_MS = 15 * 60 * 1000;    // the server starts this long after the time: a computer that is on looks every 10 minutes, so it always asks first
export const ONE_WAIT_MS = 30 * 60 * 1000;   // a job the person named is not taken back before this: they are at the computer, watching it
export const AHEAD_MS = 23 * 60 * 60 * 1000;     // the site deletes what it holds after 24 h: a run further away would lose its data before it starts
const COPY_MS = 24 * 60 * 60 * 1000;
const TASK = {apply: 'auto', ready: 'fill'};   // in this order, as the schedule: Apply for me takes the best jobs first
const ENDED = new Set(['finished', 'deleted', 'capped']);
/** Our own hand-off reasons of a form the server worked on (renderer/ready-groups.js): filled completely, or stopped at something only the person can do. */
export const FILLED = 'filled_on_server', NEEDS = 'server_needs_you';   // words-ok: our own reason ids, not page knowledge
const FORM = {prepared: FILLED, partial: NEEDS, wall: NEEDS, 'no-form': NEEDS};   // the site's state of one form; anything else started nothing, so the job waits for a later run
/** Where a form stands: complete only when the site says that it saw no robot check on it (a site that does not say it yet: the person looks first). Pure. */
export const reasonOf = job => (job?.state === 'prepared' && job.human !== false ? NEEDS : FORM[job?.state]);
/** Why the server stopped, as one of the four words the window knows (renderer/server-form.js); '' = not known. Pure. */
export const whyOf = job => (job?.human === true || job?.wall === 'bot_check' ? 'check' : ['account', 'sign_in_required'].includes(job?.wall) ? 'signin' : job?.state === 'partial' && job.left > 0 ? 'answer' : '');   // words-ok: the site's own reason ids
const pad = n => String(n).padStart(2, '0');
/** The name of a run: its local time, a minute later for each time it was already handed over and taken back (the site never runs a name it gave back). Pure. */
export const runName = (slot, tries = 0) => { const at = new Date(slot + tries * 60000); return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}`; };

/**
 * deps: {storage, allowed() -> bool, schedule: {next(kind) -> ms | null, pick(kind, {except}) -> jobs, used(kind, slot, urls), again(urls)}, side (lib/background-apply-cloud.js), build(list) -> {batch}, stamp(job, built) -> what an auto job carries,
 * site: {runSend, runTakeBack, runsRead, stop, handoff}, report: {expect, began}, markApplied(url, why), closed(url) (its posting is closed: the job's stage Closed), config(mode), uuid(), now() -> ms, log}.
 * -> {leave(why), back({all}), elsewhere(kind, slot), stopFor(session), stopForUrl(url), holds(session), handoff(session), codeOf(session), heldPress(session, step), beforeDelete(), afterDelete()}; none throws.
 */
export function createCloudRuns({storage, allowed, schedule, side, build, stamp, site, ownKey = () => '', report, markApplied, closed = async () => {}, config, uuid, now = Date.now, log = () => {}}) {
  const copies = createHeldCopies({storage, site, side, waits: [FILLED, NEEDS], now, log});
  const book = () => ({entries: [], tries: {}, ...storage.settings().cloudRuns});
  const write = patch => storage.saveSettings({cloudRuns: {...book(), ...patch}});
  const same = (a, b) => a.run === b.run && a.task === b.task;
  const put = entry => write({entries: [...book().entries.filter(each => !same(each, entry)), entry]});
  const drop = entry => write({entries: book().entries.filter(each => !same(each, entry))});
  const fresh = entry => book().entries.find(each => same(each, entry)) || entry;   // a Stop may have marked a job while the site was asked
  let tail = Promise.resolve(), refusedHere = false, refused = null;   // refusedHere: this session's hand-over was refused, and the app never closed
  const serial = work => { const value = tail.then(work); tail = value.catch(() => {}); return value; };
  const safe = (what, work) => serial(work).catch(error => { log(`scheduled run: ${what} failed`, {error: String(error?.message || error).slice(0, 160)}); return null; });

  // The jobs are this computer's again. A job whose store write failed stays in the book, and is tried again at the next look.
  async function release(entry) {
    const left = [];
    if (entry.task === 'auto' || entry.kind === 'one') for (const job of entry.jobs) if (!await side.release(job)) left.push(job);   // every run this computer marked as the server's
    if (left.length) put({...entry, state: 'free', jobs: left}); else drop(entry);
    return !left.length;
  }

  async function received(entry, sent, count, why) {
    if (sent.ok && sent.state !== 'deleted') { put({...fresh(entry), state: 'sent'}); log('scheduled run handed to the server', {kind: entry.kind, why, jobs: count}); return count; }
    // Only the site's own refusal says that it holds nothing. No answer (the network went with the lid) or a 5xx may mean that it does: the run stays out, and the next look asks.
    if (sent.ok || (sent.status >= 400 && sent.status < 500)) {
      if (!sent.ok) { refused = sent; if (entry.kind !== 'one') { storage.saveSettings({cloudRunRefused: {kind: entry.kind, code: sent.code || '', slot: entry.slot}}); refusedHere = true; } }
      await release(entry); log('scheduled run not taken by the server', {kind: entry.kind, why, status: sent.status || 0});
      return 0;
    }
    log('scheduled run: no answer, asked again when the computer is back', {kind: entry.kind, why});
    return 0;
  }

  async function handOver(kind, except, why) {
    const slot = schedule.next(kind), task = TASK[kind];
    if (slot === null || slot > now() + AHEAD_MS || book().entries.some(entry => entry.kind === kind && entry.state !== 'filled')) return 0;
    let waits = 0;   // jobs left here for want of a tailored CV or letter: the run's report says so
    const chosen = await schedule.pick(kind, {except, onWait: () => { waits++; }});
    return chosen.length ? send(kind, slot, task, chosen, why, waits) : 0;   // none, also when all of them wait: the server gets no run, so this computer does it when it is back
  }

  // `named`: the one job the person picked themselves, started at once (the site takes no other kind while its lock is on, api/ready-named.js).
  async function send(kind, slot, task, picked, why, waits = 0, named = false) {
    if (!named && sendHold(storage)) return 0;   // after a move (lib/notion-sent-look.js); a job the person names is their own send
    const unsettled = await stillToStop(picked.map(job => job.code)), chosen = picked.filter(job => !unsettled.has(job.code));
    if (!chosen.length) return 0;   // a Stop of an earlier run is still to be told: that job does not go out again before it is
    const {batch} = await build(chosen), complete = new Map(batch.jobs.map(job => [job.id, job]));
    const key = `${kind}:${slot}`, tries = book().tries[key] || 0, at = now();
    const entry = {run: runName(slot, tries), kind, task, slot, at, state: 'handing', ...(waits ? {waits} : {}), jobs: chosen.filter(job => complete.has(job.code)).map(job => ({code: job.code, url: job.url, title: job.title || '', company: job.company || '', session: uuid()}))};
    if (!entry.jobs.length) { log('scheduled run not sent', {kind, why, error: 'a job lacks its kit, CV or answers'}); return 0; }
    const items = await Promise.all(entry.jobs.map(async job => ({...complete.get(job.code), ...(task === 'auto' ? await stamp(job, complete.get(job.code), named) : {})})));
    const ai = ownKey(), draft = {...batch, task, run: entry.run, night: entry.run.slice(0, 10), fillAt: new Date(named ? at : Math.max(slot, at) + START_AFTER_MS).toISOString(), jobs: items, ...(named ? {named: true} : {})};
    const fitted = fitBatch(withOwnAi(draft, ai)), fitting = new Set(fitted.batch.jobs.map(job => job.id));
    for (const {code, why: reason} of fitted.skipped) log('scheduled run: job left on this computer', {kind, job: code, reason});
    entry.jobs = entry.jobs.filter(job => fitting.has(job.code));
    if (!entry.jobs.length) return 0;
    const refusal = sizeRefusal(storage, fitted.batch);
    if (refusal) { log('scheduled run not sent', {kind, why, error: refusal.error}); return 0; }
    write({entries: [...book().entries, entry], tries: {[key]: tries + 1, ...Object.fromEntries(Object.entries(book().tries).filter(([name]) => name !== key && Number(name.split(':')[1]) > at - COPY_MS))}});
    if (task === 'auto' || named) {   // marked as the server's, so this computer never fills or presses it meanwhile
      const marked = [];
      for (const job of entry.jobs) if (await side.adopt(job, config(task))) marked.push(job);
      entry.jobs = marked;
      if (!marked.length) { drop(entry); return 0; }
      put(entry);
    }
    const adopted = new Set(entry.jobs.map(job => job.code)), jobs = items.filter(job => adopted.has(job.id));
    const sent = await site.runSend(storage, {...draft, jobs}, {ai});
    return received(entry, sent, jobs.length, why);
  }

  /** The computer leaves (lock, sleep, shutdown, quit). */
  const leave = why => safe('hand-over', async () => {
    if (!allowed() || storage.settings().cloudOnly) return 0;   // only named jobs for this install: nothing goes by itself
    const urls = new Set();
    let jobs = 0;
    write({entries: book().entries.map(({back: _asked, ...entry}) => entry)});   // a run not taken back yet when the computer leaves again stays the server's
    for (const kind of Object.keys(TASK)) {
      jobs += await handOver(kind, urls, why);
      for (const entry of book().entries) for (const job of entry.jobs) urls.add(job.url);
    }
    return jobs;
  });

  /** The person named one job: fill it there (`send`: and press Submit). -> {ok} or {ok: false, code, error?}. */
  const one = (url, send_, jobs) => safe('named run', async () => {
    if (!allowed()) return {ok: false, code: 'consent'};
    if (book().entries.some(entry => entry.kind === 'one' && entry.state !== 'filled')) return {ok: false, code: 'busy'};
    const job = jobs.find(each => each.url === url);
    if (!job) return {ok: false, code: 'not-ready'};
    refused = null;
    if ((await stillToStop([job.code])).size) return {ok: false, code: 'no-answer'};
    const sent = await send('one', now(), send_ ? 'auto' : 'fill', [job], 'named', 0, true);
    if (sent) return {ok: true};
    return refused ? {ok: false, code: refused.code || 'refused', error: refused.error || ''} : {ok: false, code: book().entries.some(entry => entry.kind === 'one' && entry.state !== 'filled') ? 'no-answer' : 'not-ready'};
  });
  // A named job stays the server's while the person watches it: taken back only when stopped, the yes is gone, or nothing started it in time.
  async function watch(entry) {
    const waiting = allowed() && now() - entry.at < ONE_WAIT_MS && !entry.jobs.every(job => job.stopped);
    if (!waiting) { await ask(entry); return; }
    const got = await site.runsRead(storage, new Date(entry.at - COPY_MS).toISOString());
    const row = got.ok && got.runs.find(each => each.run === entry.run && each.task === entry.task);
    if (row && row.state !== 'queued') put({...fresh(entry), state: 'held'});
  }
  /** The person has a filled form of a named run in front of them: only then is "Fill and send" offered. */
  const looked = session => { const found = jobOf(job => job.session === session); if (found?.entry.kind === 'one' && found.entry.state === 'filled') storage.saveSettings({cloudOneLooked: true}); };

  async function ask(entry) {
    const got = await site.runTakeBack(storage, {task: entry.task, run: entry.run});
    if (!got.ok || typeof got.held !== 'boolean') return;   // nobody here does it on a guess
    if (!got.held) { log('scheduled run taken back', {kind: entry.kind}); if (entry.kind === 'one' && allowed()) entry.jobs.filter(job => !job.stopped).forEach(side.tellNotTaken); await release({...fresh(entry), state: 'free'}); return; }
    if (entry.kind !== 'one') schedule.used(entry.kind, entry.slot, entry.jobs.map(job => job.url));
    if (entry.task === 'auto' && entry.kind !== 'one') report.began(report.expect(entry.kind, entry.jobs), entry.jobs.map(job => job.url), {server: true, waits: entry.waits});   // its one report waits until each of them has ended
    put({...fresh(entry), state: 'held'});
  }

  // One Apply for me job. The site's reserved attempt is the proof of a press: without one, nothing was sent. An attempt of any time counts (the site allows one per job, and this computer's clock may be wrong). -> whether it is settled.
  async function settle(entry, job, got, row, ended) {
    const attempt = got.attempts.filter(each => each.job === job.code).pop(), state = attempt?.state;
    if (!ended && !['submitted', 'not_submitted', 'failed'].includes(state)) return false;   // an attempt without an answer yet may still get one
    if (!attempt && job.stopped) return true;
    // A confirmed press makes the job Applied also when its application left the list (the person removed it): the fact is never lost.
    const told = row?.jobs.find(each => each.job === job.code), server = {sentAt: entry.at, endedAt: Date.parse(told?.at) || 0, why: whyOf(told), ...(told?.state === 'stopped' && !job.stopped ? {empty: true} : {})};
    if (['submitted', 'unknown'].includes(state)) await side.relist(job);
    const saved = await side.take(job.session, state === 'submitted' ? {state, attempt: entry.run} : state === 'unknown' ? {state} : {state: 'not_submitted', reason: NEEDS}, server);
    if (saved?.retry) return false;
    if (state === 'submitted') await markApplied(job.url, 'Apply for me on our servers: the page\'s own confirmation', {job}).catch(error => log('scheduled run: Applied not saved', {error: String(error?.message || error).slice(0, 120)}));
    return true;
  }

  async function collect(entry) {
    const got = await site.runsRead(storage, new Date(entry.at - COPY_MS).toISOString());
    if (!got.ok) return;
    const row = got.runs.find(each => each.run === entry.run && each.task === entry.task), ended = entry.deleted || (row ? ENDED.has(row.state) : now() - Math.max(entry.slot, entry.at) > COPY_MS);
    if (entry.task === 'auto') await collectSent(entry, got, row, ended); else if (ended) await collectFilled(entry, row);
  }
  // An Apply for me run: each job by its attempt; those without an answer yet stay in the book.
  async function collectSent(entry, got, row, ended) {
    const left = [];
    for (const job of fresh(entry).jobs) if (!await settle(entry, job, got, row, ended)) left.push(job);
    if (left.length) put({...fresh(entry), jobs: left}); else { drop(entry); log('scheduled run: results collected', {kind: entry.kind}); }
  }
  // What the server told of one form, as the window draws it (renderer/server-form.js).
  const formFacts = (entry, row, told, reason) => ({sentAt: entry.at, endedAt: Date.parse(told.at) || 0, until: Date.parse(row.at) + COPY_MS, why: reason === NEEDS ? whyOf(told) : '', left: told.left || 0,
    ...(reason === NEEDS && [undefined, 'failed', 'no-form', 'stopped'].includes(told.state) ? {empty: true} : {})});   // empty: the server filled nothing (A270); `stopped` with no Stop of the person's says so too (A272)
  // One form of an ended run comes into Applying. -> 'back' (in the list) | 'again' (may be picked again) | 'done' (the person stopped their named job) | 'closed' (its posting is closed: marked so) | 'later' (the store could not be read).
  async function bringBack(entry, row, job) {
    const named = entry.kind === 'one';
    // A named job is in the list as the server's: it is let go first. One stopped there just leaves; one that ended with nothing still comes back to the person, never silently.
    if (named && !await side.release(job)) return 'later';
    if (named && job.stopped) return 'done';
    const told = (row && row.state !== 'deleted' ? row.jobs : []).find(each => each.job === job.code), reason = reasonOf(told) || (named ? NEEDS : undefined);
    // A335 (seen live 24 Dec 2026): a posting our server found closed was lost: a named job came back to Needs you with no reason, a scheduled one was picked again. It is closed, and stays out.
    if (told?.state === 'closed') { return await closed(job.url).then(() => 'closed', () => 'later'); }   // the store could not mark it: kept to try again, never lost
    if (!reason) return 'again';
    const filled = await site.handoff(storage, job.code).catch(() => null);   // the page to keep here (A118); none: the card offers Open in my browser, as before
    const facts = formFacts(entry, row || {at: new Date(entry.at).toISOString()}, told || {}, reason);
    return await side.adoptFilled(job, {...config('fill'), reason}, facts, filled?.ok ? filled : null) ? 'back' : 'again';
  }
  // A Ready to send run that ended: its forms come into Applying, the rest may be picked again.
  async function collectFilled(entry, row) {
    const back = [], again = [], named = entry.kind === 'one';
    for (const job of entry.jobs) {
      const came = await bringBack(entry, row, job);
      if (came === 'later') return;
      if (came === 'back') back.push(job); else if (came === 'again') again.push(job.url);
    }
    if (!named) schedule.again(again); else entry.jobs.forEach(job => (back.includes(job) ? side.tellServed(job.session) : again.includes(job.url) && side.tellNotTaken(job)));   // A270 (23 Dec 2026): only a scheduled run had a report, so a named job that failed there came back without a word
    if (back.length && !named) report.began(report.expect(entry.kind, back), back.map(job => job.url), {server: true, waits: entry.waits});
    if (back.length) put({...entry, state: 'filled', until: (Date.parse(row?.at) || entry.at) + COPY_MS, jobs: back}); else drop(entry);
    log('scheduled run: forms are back', {kind: entry.kind, forms: back.length, again: again.length});
  }

  /** Our server's copy of these forms is gone: each leaves the list, except one whose copy is kept on this computer. */
  async function expire(entry) {
    const gone = [], kept = [];
    for (const job of entry.jobs) (await side.savedServed(job.session) ? kept : gone).push(job);
    for (const job of gone) await side.letGo(job.session, [FILLED, NEEDS]);
    if (gone.length) schedule.again(gone.map(job => job.url));
    if (kept.length) put({...entry, jobs: kept}); else drop(entry);
  }

  // What one run in the book is due for, the computer being here.
  async function visit(entry, all) {
    for (const job of entry.jobs.filter(each => each.stopped && !each.heard)) await tellStop(entry, job.code);   // a Stop pressed with no network is told again
    if (entry.state === 'free') await release(entry);
    else if (entry.kind === 'one' && entry.state === 'sent') await watch(entry);
    else if (['handing', 'sent'].includes(entry.state)) { if (entry.back || entry.slot <= now() || !allowed() || schedule.next(entry.kind) === null) await ask(entry); }
    else if (entry.state === 'filled') {
      const seen = await copies.look(entry, {all});
      if (seen !== entry) put(seen);
      if (now() > seen.until) await expire(seen);
    }
    if (fresh(entry).state === 'held') await collect(fresh(entry));
  }

  /** The computer is here: `all` when the person is back, else only what is due. Asks who does each run, collects results, and lets go of forms whose copy on our server is gone. */
  const back = ({all = false} = {}) => safe('take-back', async () => {
    if (refusedHere) { refusedHere = false; storage.saveSettings({cloudRunRefused: null}); }   // the app never closed: it does the run itself, there is nothing to say
    if (all) write({entries: book().entries.map(entry => ({...entry, back: true}))});
    for (const entry of book().entries) await visit(entry, all);
    return book().entries.length;
  });

  /**
   * Whether this computer's own timer must leave this run alone: the server has it, or nobody knows yet.
   * Why (23 Dec 2026, one owner per application 3/4): the lock says who may work on one job; this says who does a whole scheduled run, so it stays beside the lock (coordinator 27 agreed).
   */
  const elsewhere = (kind, slot) => book().entries.some(entry => entry.kind === kind && entry.slot === slot && entry.state !== 'filled');
  const jobOf = fits => { for (const entry of [...book().entries].sort((one_, two) => two.at - one_.at)) {   // the newest run of the job first: an earlier one may still be in the book (A272)
    const job = entry.jobs.find(fits); if (job) return {entry, job}; } return null; };
  const holds = session => !!jobOf(job => job.session === session);

  /** The person's Stop, Cancel or Applied on a job the server has: it stops that job. A press that already happened is still told. -> whether it was one of these. */
  async function stopOne(fits) {
    const found = jobOf(fits);
    if (!found || (found.entry.task !== 'auto' && found.entry.kind !== 'one')) return false;
    const marked = {...found.entry, jobs: found.entry.jobs.map(job => (job === found.job ? {...job, stopped: true} : job))};
    put(marked);
    await tellStop(marked, found.job.code);
    return true;
  }
  // A Stop belongs to one run (A272) and names it, so told late it still ends only that run, never a newer one of the job. It is told again until the site answers. What is left of the queue's own nights (`queue`, afterDelete) has no run the site knows: by the job alone.
  async function tellStop(entry, code) {
    const heard = () => { if (book().entries.some(each => same(each, entry))) put({...fresh(entry), jobs: fresh(entry).jobs.map(job => (job.code === code ? {...job, heard: true} : job))}); };
    const told = await site.stop(storage, code, entry.kind === 'queue' ? {} : {of: {task: entry.task, run: entry.run}}).catch(() => ({ok: false}));
    // 404 (no such run) and 409 (already pressed) are the site's answer: nothing is left to tell. Not while the hand-over itself has no answer: it may still arrive.
    const over = [404, 409].includes(told.status) && fresh(entry).state !== 'handing';
    if (told.ok || over) heard(); else log('scheduled run: the Stop did not reach the site', {status: told.status || 0});
  }
  /** Tells the Stops these jobs still owe, before any of them goes to the server again. -> the codes whose Stop could not be told. */
  async function stillToStop(codes) {
    const owed = () => book().entries.flatMap(entry => entry.jobs.filter(job => job.stopped && !job.heard && codes.includes(job.code)).map(job => [entry, job.code]));
    for (const [entry, code] of owed()) await tellStop(entry, code);
    return new Set(owed().map(([, code]) => code));
  }

  /** The filled form our server kept for this application (Open in my browser puts it back), or null. */
  async function handoff(session) {
    const found = jobOf(job => job.session === session);
    if (!found || found.entry.state !== 'filled') return null;
    const got = await site.handoff(storage, found.job.code).catch(() => ({ok: false}));
    return got.ok ? got : null;
  }

  /** The site's own id of a form our server filled for this session and still keeps, or ''. */
  const codeOf = session => { const found = jobOf(job => job.session === session); return found?.entry.state === 'filled' ? found.job.code : ''; };

  /**
   * What became of the Send on a form our server keeps open (lib/held-form-wiring.js): 'press' it may leave, 'back' nothing was sent, 'sent' the site confirmed it (the job is Applied). -> whether it is written; a Send waits for it.
   * Not on the runs' own queue: it never waits for a question to the site.
   */
  async function heldPress(session, step) {
    const found = jobOf(job => job.session === session);
    if (found?.entry.state !== 'filled') return false;
    const noted = await side.heldPress(session, `held_${step === 'sent' ? 'press' : step}`);
    if (step !== 'sent') return !!noted;
    const saved = await side.take(session, {state: 'submitted', attempt: found.entry.run});
    if (!saved || saved.retry) return false;
    await markApplied(found.job.url, 'Your Send on our servers: the page\'s own confirmation', {job: found.job}).catch(error => log('held form: Applied not saved', {error: String(error?.message || error).slice(0, 120)}));
    return true;
  }

  /** Before our copies are deleted: every result the site can tell now is written. */
  const beforeDelete = () => back({all: true});
  /**
   * After they are deleted: nothing runs there any more, and the site still tells each press (the job's id and time only). `sent`: the queue's own items still out (lib/cloud-auto.js), which only its deleted results could answer.
   * What cannot be asked now stays in the book and is asked every minute. -> how many applications may have been sent without this computer knowing it yet.
   */
  const afterDelete = (sent = {}) => safe('results after the deletion', async () => {
    const extra = Object.entries(sent).map(([code, job]) => ({code, url: job.url, title: '', company: '', session: job.session, ...(job.stopped ? {stopped: true} : {}), at: job.at}));
    if (extra.length) put({run: `queue ${now()}`, kind: 'queue', task: 'auto', slot: now(), at: Math.min(...extra.map(job => job.at)), state: 'held', jobs: extra});
    for (const entry of book().entries) {
      if (entry.state === 'filled') { for (const job of entry.jobs) await side.letGo(job.session, [FILLED, NEEDS]); drop(entry); continue; }
      if (entry.state === 'held') { put({...entry, deleted: true}); await collect(fresh(entry)); }
    }
    return book().entries.filter(entry => entry.task === 'auto' && ['held', 'handing', 'sent'].includes(entry.state)).reduce((sum, entry) => sum + entry.jobs.length, 0);
  });

  return {leave, back, one, looked, elsewhere, holds, handoff, codeOf, heldPress, beforeDelete, afterDelete, stillToStop, stopFor: session => stopOne(job => job.session === session), stopForUrl: url => stopOne(job => job.url === url)};
}
