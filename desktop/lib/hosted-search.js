// Hosted Always on, the app's side (private spec jobadabra-lab:docs/specs/2026-10-16-hosted-always-on.md §2, §4b): "Search for me every day" runs on our servers while the Mac is off.
// The app sets the schedule (with the e-mail), pushes the profile and search settings, pulls the matches that arrived (the inbox) into this Mac's own store, and exports or deletes
// what we hold. The install's own key (the one Free AI uses) is the only credential. Settings: settings.hostedSearch. Guard: test/unit/main/hosted-search.test.js.
import {withoutMoveNotes} from '../renderer/notes-aside.js';
import {backThere, flying, leftThere, nothingLeft, settle, unsure} from './account-move.js';
import {refuseDelete} from './kept-there.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '../i18n/setup-notices.js';
import {withDisplay} from '../i18n/display-values.js';
import {FREE_BASE, TRIAL_KEY, ensureTrialKey, isFreeKey} from './ai-free.js';
import {handOverRefusal} from './cloud-test.js';
import {registerDevice} from './device-proof.js';
import {siteHeaders} from './device-secret.js';
import {refusedToday} from './install-token.js';
import {siteOffForUser} from './recipes.js';
import {cadence} from './cadence.js';
import {notionInUse} from './notion-gate.js';
import {log as appLog} from './log.js';
import {pageText} from './notion-read.js';   // Notion-only: the Profile our servers search with, when Notion is the store (the store's index imports this file back, through the mail choices)
import {isTwin} from './twin.js';
import {writerHeaders} from './store-writer.js';
import {signedIn} from './store/device.js';
import {savedText} from './store/text-files.js';

const BASE = FREE_BASE.replace(/\/api\/ai$/, '');
const EVERY = 10 * 60 * 1000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const keyOf = storage => storage.secret(TRIAL_KEY) || (/^JPF1\./.test(storage.secret('ANTHROPIC_API_KEY') || '') ? storage.secret('ANTHROPIC_API_KEY') : '');
// Whether this install can run Always on now: it holds the in-house key and the site is not switched off for it. Without the key it is still offered: canGetKey, ensureKey.
export const canRun = storage => { const key = keyOf(storage); return !!key && isFreeKey(key) && !siteOffForUser(); };
/** Whether the missing key can be fetched: no key here, and the site is not switched off for this run. Always on is offered then too, and getting the key is part of turning it on.
 *  Why (owner, 13 Dec 2026: "the app should help the user to do that easily … call to action right away"): the card was greyed with "Needs Built-in AI or a Pro plan", a dead end for a key that is free. */
export const canGetKey = storage => !isFreeKey(keyOf(storage)) && !siteOffForUser();
/** Gets this install's free key when it has none, the same key Built-in AI uses, and leaves the person's AI choice as it is (ensureTrialKey). -> {ok} or {ok: false, error}. */
export async function ensureKey(storage, {fetcher} = {}) {
  if (isFreeKey(keyOf(storage))) return {ok: true};
  if (siteOffForUser()) return {ok: false, error: NO_KEY};
  await ensureTrialKey(storage, fetcher);
  if (isFreeKey(keyOf(storage))) return {ok: true};
  return refusedToday(storage, 'ai') ? withDisplay({ok: false, error: 'Our servers give no more free keys to your network today. Try again tomorrow.'}, 'setupNotice.hostedKeyTomorrow')
    : withDisplay({ok: false, error: 'Could not get your free key just now. Check your connection and try again.'}, 'setupNotice.hostedKeyFailed');
}
/** This install's Always on state from its settings: {on, skipped, email, after?, copiedAt?, ...}. Never reads the site, and holds no news answer (the site keeps those). */
export const state = storage => ({on: false, skipped: false, email: '', ...storage.settings().hostedSearch});
/** Whether our servers may be running for this number: on, or not known since an import (`ask`, askAfterImport). For whoever must not act twice; uploads and hand-overs wait for a real "on". */
export const mayRun = storage => !!state(storage).on || !!state(storage).ask;
// `ask` ({owed}): an import brought this number back, and only our site knows whether Always on runs for it now. Until it said so `on` and `deleteOwed` are false: nothing is shown, sent or deleted on the file's word.
const save = (storage, patch) => storage.saveSettings({hostedSearch: {...state(storage), ...patch}});

/** lib/account-move.js settle, asked with this install's key. */
export const settleAccount = (storage, options = {}, how) => settle(storage, () => call(storage, '/api/account/email', options), how);

export const NO_ANSWER = 'Could not reach Jobadabra just now. Check your connection.';
export const UNAVAILABLE = 'Always on is not available just now.';   // the line when the site gave no reason of its own (lib/ready-site.js tells them apart)
const NO_KEY = 'Always on needs a regular install with its key.';
export const NOT_ALL_DELETED = 'Not everything is confirmed deleted on our servers yet. It is tried again the next time you open the app.';
export const TWIN_NO_WRITE = 'The live-test twin never changes Always on on our servers.';
// Why (14 Nov 2026, lg; owner: "Fix it here"): the twin runs on a copy of the owner's folder with the owner's install key, so its start pushed the owner's
// profile and schedule to our servers (13:03Z). On Always on's routes it only reads, and may press Test (the owner's own press: "use twin", 14 Nov 2026);
// config, schedule and data writes are refused before any request. Ready to send's routes stay as they were (the owner's yes of 17 Oct, docs/live-test.md).
const ALWAYS_ON = /^\/api\/hosted\//;   // every Always on route, written as a pattern so a new write route is covered too
// The account's copy takes writes from one computer: these routes also say which one this is (lib/store-writer.js).
const WRITES_THE_COPY = /^\/api\/(store\/(?!consent)|app\/phone\/store$|hosted\/restore\/verify$)/;
// An account moved to our database takes these writes only from its signed-in computer (jobadabra-web shared/store/only-copy.js movedWrite), so the sign-in goes with them.
const NEEDS_SIGN_IN = /^\/api\/hosted\/(config|schedule|gmail|phone-telegram)(\/|\?|$)/;
const twinMayNot = (route, method) => isTwin() && method !== 'GET' && ALWAYS_ON.test(route) && route !== '/api/hosted/test';
/** One call to the site with the install key. -> {ok, ...answer} or {ok: false, status?, error}. Invariant: a twin sends no Always on write but Test. */
export const call = (storage, route, options = {}) => ((options.method || 'GET') === 'GET' ? ask(storage, route, options) : flying(storage, ask(storage, route, options)));   // a write is waited for before this computer changes accounts

async function ask(storage, route, {method = 'GET', body, fetcher = globalThis.fetch, key: given, headers = {}, machine} = {}) {
  const key = given || keyOf(storage);   // `key`: one minted for an install that runs on its own engine (lib/ready-site.js)
  if (!key || !isFreeKey(key) || siteOffForUser()) return {ok: false, error: NO_KEY};
  if (twinMayNot(route, method)) return {ok: false, error: TWIN_NO_WRITE};
  const testNo = handOverRefusal(body);   // the cloud test sends our own form only, looked at here, the last step before the site
  if (testNo) return {ok: false, error: testNo};
  try {
    const device = method !== 'GET' && NEEDS_SIGN_IN.test(route) ? signedIn(storage).token : '';
    const send = async () => {
      const response = await fetcher(`${BASE}${route}`, {method, headers: {...siteHeaders(storage, key), ...(WRITES_THE_COPY.test(route) ? writerHeaders(storage, {machine}) : {}), 'Content-Type': 'application/json', ...headers, ...(device ? {'x-account-device': device} : {})}, ...(device ? {redirect: 'error'} : {}), ...(body ? {body: JSON.stringify(body)} : {})});
      const text = await response.text();
      return {response, json: (() => { try { return JSON.parse(text); } catch { return {}; } })()};
    };
    let {response, json} = await send();
    // The site takes this only from a registered computer: registered now (lib/device-proof.js), and asked once more.
    if (response.status === 403 && json.code === 'register' && await registerDevice(storage, {fetcher, again: true}) === 'registered') ({response, json} = await send());
    return response.ok ? {ok: true, ...json} : {ok: false, status: response.status, error: json.error || UNAVAILABLE, ...(typeof json.code === 'string' ? {code: json.code} : {}), ...(json.sent && typeof json.sent === 'object' ? {sent: json.sent} : {}),
      ...(Array.isArray(json.installs) ? {installs: json.installs, full: json.full === true} : {}), ...(Number.isFinite(json.left) ? {left: json.left} : {})};   // a restore's code (lib/restore.js)
  } catch { return {ok: false, error: NO_ANSWER}; }
}

// Whether our servers take a schedule yet: the site answers 404 while Always on is switched off there (HOSTED_ALWAYS_ON). Only a real HTTP answer counts and is remembered (10 minutes, per key);
// no answer (offline, a hang past 4 s) or an install that cannot call the site is "open" and is asked again next time, so a bad connection never claims "Not open yet" nor hides a closed site for long.
// Why (4 Nov 2026, owner): the choice card shows "Not open yet" for a way that cannot run, and is not pickable.
let openAt = 0, openNow = true, openFor = '';
const HANG = 4000;
/** Whether our servers take a schedule yet: `true` unless the site answered 404 for Always on (asked at most every 10 minutes per key; no HTTP answer, a hang past 4 s or a key that cannot call the site counts as open and is not remembered). `now` is for tests. */
export async function isOpen(storage, options = {}, now = Date.now()) {
  const who = keyOf(storage) || '';
  if (who === openFor && now - openAt < 10 * 60 * 1000) return openNow;
  const got = await Promise.race([call(storage, '/api/hosted/schedule', options), new Promise(resolve => setTimeout(() => resolve({ok: false}), HANG).unref?.())]);
  if (!got.status && !got.ok) return true;   // no HTTP answer: unknown, not remembered
  openNow = got.status !== 404; openAt = now; openFor = who;
  return openNow;
}

// What the hosted run reads: the search settings and the profile text as they are on this Mac. (The CV file is not sent: the profile is what the search scores against.)
// The profile comes from where the store keeps it: Notion's page when Notion is in use, else profile.md. Throws when Notion cannot be read. `fetcher` is for tests.
// Why (14 Dec 2026, run_961e8ac0): once Notion has the profile, this computer's profile.md is removed (strategy-settings.js dropLocalCopies), so people on Notion sent an empty profile and no job of theirs was ever scored.
export async function config(storage, {fetcher} = {}) {
  const read = name => { try { return fs.readFileSync(storage.path(name), 'utf8'); } catch { return ''; } };
  let search = {};
  try { search = JSON.parse(read('config/search.json')); } catch { /* none yet: the wizard saves it before this step */ }
  const profile = notionInUse(storage) ? await pageText(storage.secret('NOTION_TOKEN'), storage.settings().notionIds.NOTION_PROFILE_PAGE_ID, fetcher) : withoutMoveNotes(storage.settings().store === 'server' ? savedText(storage, 'profile') : read('profile.md'));
  return {search, profile, cv: ''};
}
// The job boards the person added go with the search while Always on is on, and are deleted with the rest (owner, 15 Dec 2026; src/hosted_run.py _boards).
// lib/job-boards-handlers.js sets the lister at start; before that (tests, a start with no window) no boards are sent.
let boardsOf = null;
/** Sets how pushConfig lists the added boards: async storage -> [{url, name}]. */
export const listBoardsWith = lister => { boardsOf = lister; };
/** The added boards as the upload lists them, or undefined when nothing lists them yet. Throws when they cannot be read. */
export const addedBoards = async storage => (boardsOf ? boardsOf(storage) : undefined);
// A good copy is remembered with its time: the card says when the profile was last copied to our servers (owner, 27 Oct 2026).
// Invariant: an empty or unreadable profile is never sent, so it cannot replace the good copy there; the next start tries again.
// The same for the added boards: sent without them, our servers would drop the person's boards, so the push waits for the next one.
export async function pushConfig(storage, options = {}) {
  const on = state(storage).on;
  let body, why = 'empty', boards;
  try { body = await config(storage, options); } catch (error) { why = error.message; }
  if (!body?.profile.trim()) { appLog('hosted', 'profile not sent to our servers', {why}); return {ok: false, error: 'Your profile could not be read just now.'}; }
  try { boards = boardsOf ? await boardsOf(storage) : undefined; } catch (error) { appLog('hosted', 'boards not sent to our servers', {why: error.message}); return {ok: false, error: 'Your job boards could not be read just now.'}; }
  if (await settleAccount(storage, options) === 'unsure' || (on && !state(storage).on)) return {ok: true, skipped: true};   // maybe or surely on another account since (lib/account-move.js), or turned off while this was read
  const done = await call(storage, '/api/hosted/config', {method: 'PUT', body: {...body, ...(boards ? {boards} : {})}, ...options});
  if (done.ok) save(storage, {copiedAt: new Date().toISOString()});
  return done;
}

// "How often" (Settings → How often, hours between searches; 0 = off) as the cloud's schedule. Why (ap 2/6, 11 Nov 2026, owner: "replicate the entire functionality/settings on the Always on"): the hours never left this Mac, so the cloud
// always ran at the site's default. The site owns the schedule and clamps it (Pro 4-24 h; a trial stays daily by the site's cost design, shared/hosted.js): this only says what the person chose. 0 is "Only when I ask".
// Why (owner, 13 Dec 2026, asked via AskUserQuestion: "Yes, stop them there too (Recommended)"): Off used to stay on this Mac and our servers went on searching every day. It means the same everywhere now: the site starts no search, and Always
// on stays on for Ready to send and Apply for me. A person who chose it before this version: the next start sends the 0 by itself (hoursHeld is not 'off' yet).
export const hoursOf = storage => ({freqHours: Math.max(0, Number(cadence(storage.settings()).search) || 0)});

// Why (23 Dec 2026): until then the site kept a trial's daily limit instead of the hours chosen, so a person who then bought Pro stayed daily. The key was `hoursSent`; its new name makes every install send its hours once more.
// What the site said it holds, as hoursHeld keeps it: 'off' for 0 hours. A site that does not know 0 answers its own hours: nothing is remembered, so the next start sends it again.
const heldBy = (freqHours, answer) => (freqHours > 0 ? freqHours : answer.freqHours === 0 ? 'off' : 0);

// Sends the chosen hours to the site's schedule and remembers which hours it took. -> {ok, skipped?, error?}. Nothing to send while Always on is off; unchanged hours send nothing.
export async function pushSchedule(storage, options = {}) {
  const wanted = hoursOf(storage);
  if (await settleAccount(storage, options) === 'unsure' || !state(storage).on || state(storage).offOwed) return {ok: true, skipped: true};
  if (state(storage).hoursHeld === (wanted.freqHours || 'off')) return {ok: true, skipped: true};
  const done = await call(storage, '/api/hosted/schedule', {method: 'PUT', body: {on: true, ...wanted}, ...options});
  // A moved account turned off on another computer stays off: only a person's press turns it on (turnOn).
  if (done.ok) save(storage, done.state === 'off' ? OFF : {hoursHeld: heldBy(wanted.freqHours, done)});
  return done;
}

// Turn on: the install's free key when it has none, the schedule (the e-mail makes the trial account), then the config. -> {ok, error?}
export async function turnOn(storage, {email}, options = {}) {
  const address = String(email || '').trim();
  if (!EMAIL.test(address)) return {ok: false, error: 'Enter an email address like you@example.com.'};
  const ready = options.key ? {ok: true} : await ensureKey(storage, options);
  if (!ready.ok) return ready;
  const set = await call(storage, '/api/hosted/schedule', {method: 'PUT', body: {on: true, ...(!options.follow && {turnOn: true}), email: address, ...hoursOf(storage)}, ...options});   // `follow`: a changed address, not a press
  if (!set.ok) return set;
  if (options.follow && set.state === 'off') { save(storage, OFF); return {ok: true, off: true}; }
  save(storage, {on: true, skipped: false, deleteOwed: false, offOwed: false, ask: undefined, email: address, after: state(storage).after || 0, hoursHeld: heldBy(hoursOf(storage).freqHours, set)});
  nothingLeft(storage);   // on again for this account by the person's own press: an older delete left undone here is over
  const pushed = await pushConfig(storage, options);
  return pushed.ok ? {ok: true} : {ok: true, warning: 'On, but your profile was not sent yet; it is sent again at the next start.'};
}

// Turn off: the schedule stops and everything we hold is deleted at once (the person's own words in the wizard: "turn it off anytime and it's deleted").
export async function turnOff(storage, options = {}) {
  if (!state(storage).on && !state(storage).ask) { save(storage, {skipped: true}); return {ok: true, receipt: null, nothing: true}; }   // never turned on here (Skip in the wizard): nothing to delete, no call to the site
  return erase(storage, options);
}

// On a moved account "Turn off" only stops what runs by itself: the data on our servers is the only copy (owner, 2 Jan 2027: "Always on is off. Your data stays on our servers."). Our site takes back
// what was posted and refuses every start; it is "off" only when it says so. Until then it is owed (`offOwed`) and tried again at the next start. The Gmail hand-off goes too, as with its switch off;
// the yes stays. `collect`: reads back what the server did, while this computer still counts as on. -> {ok, stays} | {ok: false, error?}
export async function stopRuns(storage, {collect = async () => {}, ...options} = {}) {
  save(storage, {offOwed: true});
  const off = await call(storage, '/api/hosted/schedule', {method: 'PUT', body: {on: false}, ...options});
  if (!off.ok) return off.code === 'later' ? {ok: false} : off;   // no `error`: the window says it could not turn it off, as for any account
  if (off.state !== 'off') return {ok: false};
  const gone = await call(storage, '/api/hosted/gmail', {method: 'DELETE', ...options});
  if (!gone.ok) return gone;
  await collect();
  save(storage, {...OFF, offOwed: false});
  return {ok: true, stays: true};
}
const OFF = {on: false, skipped: true, ask: undefined, after: 0, hoursHeld: 0};

// Delete my data, at any time, also while Always on is off (owner, 27 Oct 2026: "give at any time this option. But also when the user disabled the
// 'Always on'"): our servers are asked even when this Mac thinks nothing is there (an earlier install, a delete that failed).
/** Whole seconds since the person asked for a delete (`at`: ms). Our site leaves alone what was chosen after that; 0 = just now, or not known. Never negative: a clock may have been set back. */
export const askedAge = at => Math.max(0, Math.floor((Date.now() - (Number(at) || Date.now())) / 1000));
// `again`: the same ask told once more (lib/hosted-handlers.js finishDelete), so it says how long ago that was.
// -> {ok, receipt?, nothing?, kept?, error?}
export async function deleteData(storage, options = {}) {
  if (!keyOf(storage) && !options.key) {   // no install key: this Mac never sent anything, or can no longer ask for it; an owed delete would otherwise hold the pushes back for good
    if (state(storage).deleteOwed) save(storage, {deleteOwed: false});
    return {ok: true, nothing: true};
  }
  return erase(storage, options);
}
/** Back on the account whose delete was left undone (lib/account-move.js): whether our site still holds Always on's data for it. Its own word, never this computer's; nothing there ends the matter. */
export async function stillHeld(storage, options = {}) {
  if (!backThere(storage) || state(storage).on) return false;
  const got = await call(storage, '/api/hosted/schedule', options);
  if (!got.ok || got.schedule === undefined) return false;   // no answer: asked again
  const held = !!got.copy || ['on', 'paused'].includes(got.schedule?.state);   // an 'off' row alone stays behind a delete made on another computer
  if (!held) nothingLeft(storage);
  return held;
}

/** The address of the account our site says this computer is on; '' when it has none or does not answer. */
export async function accountOf(storage, {fetcher, key} = {}) {
  const got = await call(storage, '/api/account/email', {fetcher, key});
  return got.ok ? String(got.email || '').toLowerCase() : '';
}

/** Whether our site says this computer has no account: it answers, with no address. Refused or unanswered is not a "no". */
export async function noAccountThere(storage, {fetcher, key} = {}) {
  const got = await call(storage, '/api/account/email', {fetcher, key});
  return got.ok && !got.email;
}

// Turning Always on off and "Delete server data" are one delete (the store design: both delete everything stored). "Deleted" only when our site confirms `everything`, its
// account store included; until then it is owed and tried again at the next start.
// A late one leaves what was chosen since, and names it: `kept` ['copy', 'alwaysOn']. Then nothing is owed any more, and nobody is told "deleted".
async function erase(storage, {again = false, ...options}) {
  const refused = refuseDelete(storage);
  if (refused) return refused;
  const which = await settleAccount(storage, options, {atOnce: true});
  if (which === 'moved') return {ok: false, stored: true};   // the copy there is another computer's: this was not meant for it
  // Told again, or pressed again while an ask is still open: the first press's time, so what was chosen since stays. With Always on visibly on, the question was asked anew.
  const {deleteOwed, deleteAskedAt, on} = state(storage), asked = ((again || (deleteOwed && !on)) && deleteAskedAt) || Date.now();
  // An older "deleted" line must not stand over a delete that failed.
  const owe = () => save(storage, {deleteOwed: true, deleteAskedAt: asked, ask: undefined, ...(state(storage).deletedAt ? {deletedAt: ''} : {})});
  if (which === 'unsure') { owe(); return {ok: false, error: NO_ANSWER}; }
  const gone = await call(storage, '/api/hosted/data', {method: 'DELETE', body: {age: askedAge(asked)}, ...options});
  const kept = gone.ok && Array.isArray(gone.kept) ? gone.kept : [];
  const off = patch => { save(storage, {on: false, skipped: true, ask: undefined, after: 0, hoursHeld: 0, ...patch}); storage.saveSettings({cloudConsent: null, heldCopy: null}); };   // the yes goes with the data (lib/cloud-consent.js): turning it on again asks again
  // 401: this computer may not say it. Always on stops here, and what our servers hold is not called deleted. Where our site has no account for it (never had one, or taken off it), the debt could never
  // be paid and would stop a mailed code for good (lib/email-join.js): it ends, and where an account is known the card says what was left there. Otherwise (a key refused for now) it stays owed.
  if (gone.status === 401) {
    off();
    if (!await noAccountThere(storage, options)) { owe(); return {ok: false, error: NOT_ALL_DELETED}; }
    save(storage, {deleteOwed: false, deleteAskedAt: 0});
    leftThere(storage);
    return again ? {ok: true, nothing: true, unreachable: true, left: true} : {ok: false, partly: true, unreachable: true, left: true};
  }
  // Refused because the account's data has moved to our servers (or is moving): nothing is owed, or the delete would run by itself once the data is back.
  if (gone.status === 409) { save(storage, {deleteOwed: false, deleteAskedAt: 0}); return {ok: false, error: gone.error, moved: true}; }
  if (!gone.ok) { owe(); return gone; }
  if (!kept.includes('alwaysOn')) await call(storage, '/api/hosted/schedule', {method: 'PUT', body: {on: false}, ...options});
  off({copiedAt: '', ...(gone.everything === true ? {deletedAt: new Date().toISOString()} : {})});
  // A site from before `everything` answers ok without it: what it deleted stands, but it never said the store is gone, so neither do we.
  if (gone.everything !== true && !kept.length) { owe(); return {ok: false, error: NOT_ALL_DELETED, partly: true}; }   // partly: what it holds for the app is gone, so the app's own follow-ups still run
  save(storage, {deleteOwed: false, deleteAskedAt: 0});
  nothingLeft(storage);
  return {ok: true, receipt: gone.receipt || null, ...(kept.length ? {kept} : {})};
}

// The server's schedule for this install (state, why it paused, the next run): null when it has none or cannot be reached.
export async function schedule(storage, options = {}) {
  const got = await call(storage, '/api/hosted/schedule', options);
  return got.ok ? got.schedule || null : null;
}

/** After an import that brought this number back: asks our site whether Always on runs for it, once. A delete the file still owed is asked again only where it is off: what was stored after it is not that delete's.
 *  -> whether it is known now; no answer: asked again later (lib/hosted-handlers.js). */
export async function askAfterImport(storage, options = {}) {
  if (!state(storage).ask) return true;
  if (!(await ensureKey(storage, options)).ok) return false;
  const got = await call(storage, '/api/hosted/schedule', options), {ask} = state(storage);
  if (!ask) return true;   // turned on, off or deleted while we asked
  if (got.ok ? got.schedule === undefined : got.status !== 401) return false;   // null: no schedule there, so nothing runs; no such field: a page we cannot read, no answer. 401: no such computer there
  const on = ['on', 'paused'].includes(got.schedule?.state);
  save(storage, {on, ask: undefined, hoursHeld: 0, deleteOwed: !on && ask.owed, ...(on ? {skipped: false} : {after: 0, copiedAt: ''})});
  return true;
}

// "Download my hosted data": the JSON we hold, written to `file`.
export async function exportTo(storage, file, options = {}) {
  const got = await call(storage, '/api/hosted/export', options);
  if (!got.ok) return got;
  const data = {...got};
  delete data.ok;
  fs.writeFileSync(file, JSON.stringify(data, null, 1));
  return {ok: true, file};
}

// Test on our servers (owner, 4 Nov 2026: "the test button should be both for easiest (our servers) and for Advanced"; 5 Nov: "One real run"): one real run now, the site's POST /api/hosted/test,
// then its steps read back in the shape the Test row already draws (renderer/pages/always-on-test.js). -> {ok, run} or {ok: false, error}.
export const testStart = (storage, options = {}) => call(storage, '/api/hosted/test', {method: 'POST', ...options});

/** The run's steps from the site, as the Test row reads them: {found, verdict: running | passed | failed, steps: [{id, title, state, line}], runId, url}. A failed read keeps the ticks already shown. */
export async function testRead(storage, runId, options = {}) {
  const got = await call(storage, `/api/hosted/test${runId ? `?run=${encodeURIComponent(runId)}` : ''}`, options);
  if (!got.ok) {
    // Why (5 Nov 2026, Gitar on #3199): a 4xx (revoked key, unknown run, a closed route) or the local no-key refusal never clears by polling: end the test with the reason now.
    // Only "no answer" (offline), 408, 429 and 5xx are worth another poll.
    const lasting = got.status ? got.status >= 400 && got.status < 500 && got.status !== 408 && got.status !== 429 : got.error === NO_KEY;
    return lasting ? {found: true, verdict: 'failed', steps: [], url: '', error: got.error} : {found: false, verdict: 'running', steps: [], url: '', error: got.error};
  }
  const run = got.run;
  if (!run) return {found: false, verdict: 'running', steps: [], url: ''};
  const steps = (run.steps || []).map(step => ({id: step.key, title: step.label, state: step.state, line: step.state === 'failed' || step.state === 'skipped' ? step.note || '' : step.note && step.key === 'found' ? `${step.note} new` : '', settings: step.settings === true}));   // settings: the site asks for the "Check your notification settings" link beside this step (owner, 5 Nov 2026)
  const verdict = run.status === 'running' ? 'running' : run.status === 'ok' && steps.every(step => step.state !== 'failed') ? 'passed' : 'failed';
  return {found: true, verdict, steps, url: '', runId: run.id, search: searchOf(run.search)};
}

/** The first search the Test started, apart from the verdict (the site answers the verdict in about 10 s and the search later): {state: running | ok | failed, found, note} or null when the site sends none (an older site: the verdict then waits for the search itself). */
function searchOf(search) {
  if (!search || typeof search !== 'object') return null;
  const state = search.status === 'ok' ? 'ok' : search.status === 'failed' ? 'failed' : 'running';
  const note = (search.steps || []).find(step => step.state === 'failed' && step.note)?.note || '';
  return {state, found: Number.isFinite(search.found) ? search.found : 0, note};
}

const pulling = new WeakSet();   // the stores whose inbox is being added now
/**
 * Pull what arrived while this Mac was off into its own store (the engine adds the rows: src/hosted_run.py --merge). -> {ok, added}. One at a time: a pull during another adds nothing, the next look takes what is left.
 * Why (24 Dec 2026, the owner's log): the Mac slept through a merge, and every look started one more on the same inbox file, up to three at once; the first to end deleted the file under the others.
 */
export async function pullInbox(storage, runEngine, options = {}) {
  if (pulling.has(storage)) return {ok: true, added: 0};
  pulling.add(storage);
  try { return await pullOnce(storage, runEngine, options); } finally { pulling.delete(storage); }
}

async function pullOnce(storage, runEngine, options) {
  const open = unsure(storage), which = await settleAccount(storage, options);
  if (which === 'unsure' || !state(storage).on) return {ok: true, added: 0};
  if (open) pushConfig(storage, options).catch(() => {});   // what was held back meanwhile
  const got = await call(storage, `/api/hosted/inbox?after=${state(storage).after || 0}`, options);
  if (!got.ok) return got;
  const matches = got.matches || [];
  if (!matches.length) return {ok: true, added: 0};
  const file = path.join(os.tmpdir(), `jp-hosted-inbox-${process.pid}.json`);
  fs.writeFileSync(file, JSON.stringify(matches));
  try {
    const {code, stdout} = await runEngine(['src', 'hosted', '--merge', file]);
    if (code !== 0) return {ok: false, error: 'Could not add the new matches just now.'};
    save(storage, {after: Math.max(...matches.map(match => match.id)), lastPullAt: new Date().toISOString()});
    const added = Number(/(\d+) new matches added/.exec(stdout || '')?.[1] || 0);
    appLog('hosted', 'server search results arrived', {arrived: matches.length, added});
    return {ok: true, added, arrived: matches.length};
  } finally { fs.rmSync(file, {force: true}); }
}

// At start and every few minutes while the app is open (an inbox pull is also the app contact that keeps the 14-day pause away).
export function keepFresh(storage, runEngine, onAdded = () => {}, options) {
  const tick = () => pullInbox(storage, runEngine, options).then(done => { if (done.added) onAdded(done); }).catch(() => {});
  tick();
  setInterval(tick, EVERY).unref();
}
