// The iPhones this computer allowed, and the locked copy of the lists for them. One owner of that state; the site (jobadabra-web api/phone-copy.js) only passes on what it cannot open.
// Owner, 24 Dec 2026: "i approve" to the design. The steps and limits: jobadabra-web docs/superpowers/specs/2026-12-24-phone-copy-design.md. Bytes: lib/phone-pair.js.
// Invariants: a phone is allowed only by the person's press here, for a request that knows the secret of the code on this screen, after its number was readable for a moment;
//   the copy's key is locked only for phones in THIS computer's list, never for one the site names; after any phone goes, the next copy has a new key;
//   a press counts only from a phone in this computer's list, signed by it, at most 14 days old, and once: its number is remembered longer than that;
//   what ends is ended here first, then at the site, asked again until it answers; no title, company, number, code or key in a log. The keys are in a sealed file of their own, so "export with keys" never holds them.
// Guard: test/unit/main/phone-link.test.js.
import {createCipheriv, createHash, randomBytes} from 'node:crypto';
import * as hosted from './hosted-search.js';
import {log as appLog} from './log.js';
import {checked, codeText, lockFor, newHello, newSecret, openPress} from './phone-pair.js';
import * as storeAsk from './store-ask.js';
import * as storeConsent from './store-consent.js';
import {asThisComputer, movedHere} from './store/device.js';
import {afterMoveBack} from './store-push.js';
import * as storeId from './store-id.js';
import {isTwin} from './twin.js';

export const WORDS_VERSION = 1, MAX_PHONES = 3, READ_MS = 1500, MAX_COPY = 1_000_000;   // WORDS_VERSION: the question's words; the site keeps the same number
const SITE_PATH = '/api/app/phone/';   // the computer's own addresses; a phone's are /api/phone/ (owner, 24 Dec 2026: a prefix per caller)
const FILE = 'phone-link.sealed', FRESH_MS = 7 * 86400_000, PAD = 32 * 1024, DAY = 86400_000, PRESS_MS = 14 * DAY, TAKEN_MS = 30 * DAY;
const fresh = () => ({phones: [], key: null, past: [], taken: {}, n: 0, owed: [], all: false});   // past: earlier keys, only to open presses that were on their way when the key changed; taken: a press's number -> when it was made
const same = what => createHash('sha256').update(JSON.stringify({...what, made: ''})).digest('base64');   // whether the lists changed; when they were made does not count
const gone = done => done.ok || done.status === 401;   // 401: the site has no such install, so nothing is held. Never a 404: the site deletes also while the feature is off, so a 404 is a wrong address and says nothing about what is held

/** The lists, locked: AES-256-GCM, filled up so its length says little. The key's name and the copy's number are sealed in, so an old copy cannot pass as a new one. */
export function lockCopy(lists, {name, bytes}, n) {
  const text = Buffer.from(JSON.stringify(lists)), about = Buffer.from(`jobadabra copy 1 ${name} ${n}`), iv = randomBytes(12);
  if (text.length > MAX_COPY) throw new Error('the copy is too large');
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(bytes, 'base64'), iv).setAAD(about), full = Buffer.concat([text, Buffer.alloc((PAD - text.length % PAD) % PAD, 0x20)]);
  return Buffer.concat([iv, cipher.update(full), cipher.final(), cipher.getAuthTag()]).toString('base64');
}

/** `lists()` -> what the copy holds (lib/phone-lists.js), to which this file adds `took`. `act(what, code)`: lib/phone-presses.js; `changed()`: a press changed a job. `call`, `now`, `twin` and `hasKey` are for a test. */
export function createPhoneLink({storage, lists, act = async () => 'later', changed = () => {}, call = hosted.call, account = asThisComputer, now = Date.now, twin = isTwin, hasKey = () => !!hosted.keyOf(storage)}) {
  const site = (method, path, body) => (twin() ? Promise.resolve({ok: false, error: 'twin'}) : call(storage, path.startsWith('/') ? path : `${SITE_PATH}${path}`, {method, ...(body ? {body} : {})}));   // the twin holds the owner's install key: it never touches the owner's phones
  let open = null, asked = {at: -Infinity, on: false}, last = Promise.resolve();
  const queued = job => { const run = last.then(job); last = run.catch(() => {}); return run; };   // one change at a time
  // Who may read the account's copy has its own line: it changes only settings, never the sealed file, so a press never waits behind a list upload (1 Jan 2027: 80 s, with nothing shown).
  let chosen = Promise.resolve();
  const choose = job => { const run = chosen.then(job); chosen = run.catch(() => {}); return run; };
  const read = () => { const sealed = storage.readText(FILE); return sealed ? {...fresh(), ...JSON.parse(storage.unseal(sealed))} : fresh(); };   // throws when this computer cannot open it: never taken for "no phones"
  const save = state => storage.writeText(FILE, storage.seal(JSON.stringify(state)));
  const newKey = () => ({name: `k${randomBytes(9).toString('base64url')}`, bytes: randomBytes(32).toString('base64')});
  const locksOf = state => Object.fromEntries(state.phones.filter(phone => phone.has !== state.key.name).map(phone => [phone.id, lockFor({...phone, name: state.key.name, copyKey: Buffer.from(state.key.bytes, 'base64')})]));

  /** Out of this computer's list, with a new key for those that stay; the site is owed the news. */
  function drop(state, ids) {
    const phones = state.phones.filter(phone => !ids.includes(phone.id)), left = phones.length < state.phones.length;
    return {...state, phones, key: phones.length ? (left ? newKey() : state.key) : null, past: phones.length ? (left ? [state.key, ...state.past].slice(0, 3) : state.past) : [], owed: [...new Set([...state.owed, ...ids])]};
  }
  const over = done => gone(done) || !hasKey();   // no install key left: the site cannot know who asks, and deletes the copy itself after 30 days
  async function pay() {
    let state = read();
    if (state.all) { if (!over(await site('DELETE', 'all'))) return false; state = {...read(), all: false, owed: []}; save(state); }
    for (const id of state.owed) if (over(await site('DELETE', `phones?id=${id}`))) { state = {...read(), owed: read().owed.filter(one => one !== id)}; save(state); }
    return !state.owed.length;
  }
  async function send(onlyNew = false) {
    const state = read();
    if (!state.phones.length) return {ok: true, sent: false};
    const held = await lists(), what = held && {took: Object.keys(state.taken), ...held};   // the presses this computer has handled: random numbers the phone made, so it knows which of its own no longer wait
    if (!what) return {ok: false, error: 'not read yet'};   // the app has just started: an empty list would wipe the phone's
    const sum = same(what);
    if (onlyNew && state.sum === sum && state.sentKey === state.key.name && now() - state.n < FRESH_MS) return {ok: true, sent: false};   // unchanged, and well inside the 30 days the site keeps a copy
    for (let turn = 0, n = Math.max(state.n + 1, now()); turn < 2; turn++) {
      const done = await site('PUT', 'copy', {n, key: state.key.name, copy: lockCopy(what, state.key, n), locks: locksOf(state)});
      if (done.ok) { save({...read(), n, sum, sentKey: state.key.name, phones: state.phones.map(phone => ({...phone, has: state.key.name}))}); return {ok: true, sent: true}; }
      if (done.error !== 'older' || !(done.n < now() + 86400_000)) return {ok: false, error: done.error};   // a number from far ahead was not ours
      n = done.n + 1;
    }
    return {ok: false, error: 'older'};
  }
  /** What a press says, or null: taken before, from a phone we do not know, or not to be opened. */
  const openedBy = (state, from, {phone, id, body}) => from && !Object.hasOwn(state.taken, id) && openPress({phone, id, body, sign: from.sign, keys: [state.key, ...state.past]});
  /** The presses waiting at our site. Each is taken once, and our site deletes it when it is dealt with; one that has to wait stays there. */
  async function collect() {
    if (!read().phones.length) return;
    const got = await site('GET', 'presses');
    if (!got.ok || !Array.isArray(got.presses)) return;
    const done = [];
    let wrote = false;
    for (const {phone, id, body} of got.presses) {
      const state = read(), from = state.phones.find(one => one.id === phone);
      const text = openedBy(state, from, {phone, id, body});
      let press = null;
      try { press = JSON.parse(text || 'null'); } catch { /* not a press */ }
      if (press && Number.isFinite(press.at)) {
        const age = now() - press.at, said = age <= PRESS_MS && age > -DAY ? await act(String(press.do), String(press.job)).catch(() => 'later') : 'kept';
        if (said === 'later') continue;
        wrote ||= said === 'done';
        save({...read(), taken: {...Object.fromEntries(Object.entries(read().taken).filter(([, at]) => now() - at < TAKEN_MS)), [id]: Math.min(press.at, now())}});
      }
      done.push({phone, id});   // dealt with, taken before, or nobody's we know: it need not wait there
    }
    if (done.length) await site('POST', 'presses', {done});
    if (wrote) changed();
  }
  // Who may read the account's copy. Moved: the computer's own sign-in, and no store id (the move made a new store).
  const giveView = async body => {
    if (!movedHere(storage)) return site('PUT', '/api/app/phone/store', {...body, ...(body.allow ? storeId.asked(storage) : {})});
    if (twin()) return {ok: false, error: 'twin'};
    const done = await account(storage, '/api/app/phone/store', {method: 'PUT', body});
    return !body.allow && done.status === 401 ? site('PUT', '/api/app/phone/store', body) : done;   // signed out, taking back still goes: it only takes away, and our site takes it from the install key
  };
  const finalNo = done => done.status === 400 || done.error === 'not connected' || (movedHere(storage) && done.status === 404);   // 'not trusted yet', a busy site or a refused sign-in is not final
  // Moved: a yes that did not get through is kept and sent after a later round (also after the next sign-in), so the question does not come back; a clear "no" is on record.
  async function tellMoved(id, allow) {
    if (allow) storeAsk.setUnknown(storage, id);
    else storeAsk.setLeaving(storage, id);   // first: also drops a kept yes, and stands until our site has taken it
    const done = said('account copy', await giveView({id, allow}));
    if (done.ok) { storeAsk.setReads(storage, id, allow); return {ok: true}; }
    if (!allow) return {ok: false, error: done.error};
    if (finalNo(done)) { storeAsk.setReads(storage, id, false); return {ok: false, error: done.error}; }
    storeAsk.setWaiting(storage, id);
    return {ok: true, waiting: true};
  }
  async function tell(id, allow) {
    if (movedHere(storage)) return tellMoved(id, allow);
    // A yes names the copy this computer knows (the site's field `store`): one started again elsewhere refuses it instead of this computer taking its place.
    const before = storage.settings().storeAsked || null;
    if (allow) storeAsk.setUnknown(storage, id);   // first: the site may take it and the answer be lost
    const done = said('account copy', await giveView({id, allow}));
    if (done.ok) storeAsk.setReads(storage, id, allow);
    else if (allow && done.status >= 400 && done.status < 500) storeAsk.setRefused(storage, id, before);
    return done.ok ? {ok: true} : {ok: false, error: done.error};
  }
  /** No code was ever made here, and nothing is kept or owed. A file that cannot be opened counts as used. */
  const neverUsed = () => { try { const state = read(); return !state.used && !state.phones.length && !state.owed.length && !state.all; } catch { return false; } };
  const said = (what, done) => { appLog('phone', what, {ok: !!done.ok, status: done.status || 0}); return done; };

  return {
    /** For Settings: the phones, and whether the site has yet to hear of a disconnect. Never a key. */
    view() {
      const moved = storage.settings?.().store === 'server';   // on our servers there is no copy: the phone question says so (renderer/store-consent-words.js)
      try { const state = read(); return {ok: true, moved, phones: state.phones.map(({id, model, allowed, seen = null}) => ({id, model, allowed, seen, reads: storeAsk.reads(storage, id), leaving: storeAsk.leaving(storage).includes(id)})), telling: state.all || state.owed.length > 0, max: MAX_PHONES}; } catch { return {ok: false, phones: [], telling: false, moved, max: MAX_PHONES}; }
    },
    /** Whether our site has this on. Asked once in 10 minutes at most; no answer means not now. */
    async offered() { if (now() - asked.at > 600_000) asked = {at: now(), on: (await site('GET', 'phones')).ok === true}; return asked.on; },
    /** The person said yes to the question and wants a code. -> {ok, text, ends}: what the QR code holds. */
    begin: agreed => queued(async () => {
      if (agreed !== WORDS_VERSION) return {ok: false, error: 'consent'};
      open = null;
      if (read().phones.length >= MAX_PHONES) return {ok: false, error: 'too_many'};
      const done = said('code', await site('POST', 'link', {agreed}));
      if (!done.ok) return {ok: false, error: done.error};
      save({...read(), used: true});   // from here on the site holds something of this person: their yes
      open = {secret: newSecret(), ends: done.ends, asks: new Map(), shown: null};
      return {ok: true, text: codeText(done.link, open.secret), ends: done.ends};
    }),
    /** One look while the code is on the screen. -> {step: waiting | number | refused | over | offline, number, model, id, ready}. `refused`: a phone asked that did not know this code. */
    look: () => queued(async () => {
      if (!open) return {step: 'over'};
      const done = await site('GET', 'phones');
      if (!done.ok) return {step: 'offline'};
      const ask = done.phones.find(phone => !phone.allowed);
      if (!ask) { const was = open.shown; if (was) open = null; return {step: was || Date.parse(open.ends) <= now() ? 'over' : 'waiting'}; }   // it cancelled, or its time is over
      const mine = open.asks.get(ask.id);
      if (!ask.hello && !mine) {
        const pair = newHello();
        open.asks.set(ask.id, pair);
        await site('PUT', 'phones', {id: ask.id, hello: pair.hello});
        return {step: 'waiting'};
      }
      if (ask.hello && !ask.keys && mine?.hello === ask.hello) return {step: 'waiting'};
      if (!ask.hello) { await site('PUT', 'phones', {id: ask.id, hello: mine.hello}); return {step: 'waiting'}; }   // the first answer was lost
      const good = mine?.hello === ask.hello && checked({pledge: ask.pledge, keys: ask.keys, hello: mine.hello, secret: open.secret});
      if (!good) { open = null; save({...read(), owed: [...new Set([...read().owed, ask.id])]}); await pay(); return {step: 'refused'}; }
      if (open.shown?.id !== ask.id) open.shown = {id: ask.id, model: String(ask.model || 'iPhone').slice(0, 40), at: now(), ...good};
      return {step: 'number', id: ask.id, number: good.number, model: open.shown.model, ready: now() - open.shown.at >= READ_MS};
    }),
    /** The person pressed Allow under this number. */
    allow: id => queued(async () => {
      const shown = open?.shown;
      if (!shown || shown.id !== id || now() - shown.at < READ_MS) return {ok: false, error: 'not shown'};
      const state = read(), key = state.key || newKey(), {priv} = open.asks.get(id), phone = {id, model: shown.model, agree: shown.agree, sign: shown.sign, priv, has: key.name, allowed: new Date(now()).toISOString()};
      const done = said('allowed', await site('PUT', 'phones', {id, key: key.name, lock: lockFor({...phone, name: key.name, copyKey: Buffer.from(key.bytes, 'base64'), secret: open.secret})}));
      if (!done.ok) return {ok: false, error: done.error};
      open = null;
      save({...read(), key, phones: [...state.phones, phone]});
      const copy = said('copy', await send().catch(() => ({ok: false})));
      return {ok: true, copied: copy.ok};
    }),
    /** Cancel, "Don't allow" or "They don't match": the code and the request end. */
    refuse: () => queued(async () => {
      const asks = [...(open?.asks.keys() || [])];
      open = null;
      if (asks.length) { save({...read(), owed: [...new Set([...read().owed, ...asks])]}); await pay(); }
      return {ok: true};
    }),
    /**
     * One press for one phone: may it read the account's copy on our servers (`allow` false takes it back). Called only by the person's own "Allow" (renderer/store-consent-ask.js askPhoneCopy).
     * Only a phone in this computer's list, and a yes only while the person's own yes to the copy stands. -> {ok} or {ok: false, error: 'off' | 'not this computer' | 'no consent' | the site's}.
     */
    storeAccess: (id, allow) => choose(async () => {
      if (!storeConsent.storeOn()) return {ok: false, error: 'off'};
      if (!read().phones.some(phone => phone.id === id)) return {ok: false, error: 'not this computer'};
      afterMoveBack(storage);
      if (allow === true && !storeConsent.agreed(storage)) return {ok: false, error: 'no consent'};
      // Why (1 Jan 2027, real use): until this computer's first round ended well our site trusts no writer and answers 409, so the press is kept and sent then. Never "on" before the site says so.
      if (allow === true && !storage.settings().storeCopiedAt) { storeAsk.setWaiting(storage, id); return {ok: true, waiting: true}; }
      if (allow !== true && !movedHere(storage) && storeAsk.waiting(storage).includes(id)) { storeAsk.setReads(storage, id, false); return {ok: true}; }   // never sent, so there is nothing to take back there
      return tell(id, allow === true);
    }),
    /** The kept Allows, once a round has ended well. -> {sent}: how many our site took. One it did not get waits for the next round; a clear "no" ends it. */
    sendWaiting: () => choose(async () => {
      let sent = 0;
      afterMoveBack(storage);
      storeAsk.dropStaleWaiting(storage);
      // Taking back first, and with no yes or first round asked for: it only takes away.
      for (const id of storeAsk.leaving(storage)) {
        const done = said('account copy', await giveView({id, allow: false}));
        if (done.ok || done.status === 400) storeAsk.setReads(storage, id, false);
      }
      if (!storeConsent.storeOn() || !storeConsent.agreed(storage) || !storage.settings().storeCopiedAt) return {sent};
      for (const id of storeAsk.waiting(storage)) {
        if (!read().phones.some(phone => phone.id === id)) { storeAsk.dropWaiting(storage, id); continue; }   // gone meanwhile: its kept yes goes with it
        const done = said('account copy', await giveView({id, allow: true}));
        if (done.ok) { storeAsk.setReads(storage, id, true); sent += 1; }
        else if (finalNo(done)) storeAsk.dropWaiting(storage, id);
      }
      return {sent};
    }),
    /** Out here at once. -> {ok, told}: told = the site has confirmed. */
    disconnect: id => queued(async () => {
      save(drop(read(), [id]));
      if (storeAsk.waiting(storage).includes(id) || storeAsk.leaving(storage).includes(id)) storeAsk.setReads(storage, id, false);   // gone: nothing more is sent for it
      const told = await pay();
      said('disconnected', {ok: told});
      if (read().phones.length) await send().catch(() => {});
      return {ok: true, told};
    }),
    /**
     * "Delete everything": works also when the sealed file cannot be opened. Only what the site can hold is owed until it answers.
     * Why (review of #5405): the debt was written for everybody, so a person without a phone got the iPhone row and a request every 5 minutes.
     */
    forgetAll: () => queued(async () => {
      open = null;
      if (neverUsed()) return {ok: true, told: gone(await site('DELETE', 'all'))};   // asked once all the same, for an earlier install
      save({...fresh(), all: true});
      const told = await pay();
      said('all deleted', {ok: told});
      return {ok: true, told};
    }),
    send: () => queued(async () => said('copy', await send())),
    /** Only the presses, for a move of the data (lib/presses-before-move.js). */
    collect: () => queued(collect),
    /** What our site still holds of this computer's phones and is not written here -> {left, unread: of them cannot be opened}, or null: not known. Not queued: a collect may itself be waiting for the move to end. */
    async uncollected() {
      const state = read();
      if (!state.phones.length) return {left: 0, unread: 0};
      const got = await site('GET', 'presses');
      if (!got.ok || !Array.isArray(got.presses)) return null;
      const ours = got.presses.map(press => ({press, from: state.phones.find(one => one.id === press.phone)})).filter(({press, from}) => from && !Object.hasOwn(state.taken, press.id));
      return {left: ours.length, unread: ours.filter(({press, from}) => !openedBy(state, from, press)).length};
    },
    /** The phones' presses first, so the copy that follows shows them; then a new copy when the lists changed, or a week after the last one. */
    sync: () => queued(async () => { await collect().catch(error => appLog('phone', 'presses not read', {error: error.name})); const done = await send(true); return done.sent || !done.ok ? said('copy', done) : done; }),
    /** At start and every 5 minutes: pays what is owed, and learns of a phone that disconnected itself. A phone only the site knows is not ours: it goes. */
    settle: () => queued(async () => {
      const state = read();
      if (!state.phones.length && !state.owed.length && !state.all) return {ok: true};   // never used: no request
      const paid = await pay();
      if (!read().phones.length) return {ok: paid};
      const done = await site('GET', 'phones');
      if (!done.ok) return {ok: false};
      const there = done.phones.filter(phone => phone.allowed).map(phone => phone.id), here = read().phones.map(phone => phone.id);
      const left = here.filter(id => !there.includes(id)), strange = there.filter(id => !here.includes(id));
      for (const id of left) if (storeAsk.waiting(storage).includes(id) || storeAsk.leaving(storage).includes(id)) storeAsk.setReads(storage, id, false);   // it disconnected itself: the site has it no more, so nothing is owed for it
      if (left.length || strange.length) { save(drop(read(), [...left, ...strange])); await pay(); if (left.length && read().phones.length) await send().catch(() => {}); }
      const seen = new Map(done.phones.map(phone => [phone.id, phone.seen || null])), kept = read();
      if (kept.phones.some(phone => (phone.seen || null) !== (seen.get(phone.id) ?? null))) save({...kept, phones: kept.phones.map(phone => ({...phone, seen: seen.get(phone.id) ?? null}))});
      return {ok: true, left: left.length};
    }),
  };
}
