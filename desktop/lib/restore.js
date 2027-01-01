// "Restore from Always on" (owner, 30 Dec 2026, "I approve" to the design after a lost Mac): the profile, search settings, added job boards and found jobs our servers hold come back on this computer with a code mailed to
// the person's address. The site's half: jobadabra-web api/hosted-restore.js. The screens: renderer/pages/restore.js.
// Invariants: nothing is written here before the person presses Restore, and nothing there at all until they restored or chose to replace it (`heldThere`, asked before every first "Turn on Always on"). What Notion holds is
// never overwritten. Automatic applying is off afterwards. The mailed code, the address and the profile are never logged. Guard: test/unit/main/restore.test.js.
import {log as appLog} from './log.js';
import {importedSettings} from './after-import.js';
import * as hosted from './hosted-search.js';
import {installNames} from './install-names.js';
import {notificationLanguage} from './notification-language.js';
import {notionInUse} from './notion-gate.js';
import {SITE} from './recipes.js';
import {saveLocal} from './strategy-settings.js';
import {titlesOf} from './target-roles.js';

const REASONS = ['wait', 'bad_address', 'expired', 'wrong', 'locked', 'devices', 'other', 'later'];
const list = value => (Array.isArray(value) ? value : []);
const refused = answer => ({ok: false, reason: REASONS.includes(answer.error) ? answer.error : 'offline', ...(Number.isFinite(answer.left) ? {left: answer.left} : {})});
let found = null;   // what the site handed over, in memory only: the app closed before Restore leaves nothing here, and a new code brings it again

/** Whether the site offers it (it answers 404 while its switch is off). Asked without a key, so looking at Welcome registers nothing. No answer: not offered now. */
export const offered = async options => await switchSays(options) === 401;
const switchSays = async ({fetcher = globalThis.fetch} = {}) => { try { return (await fetcher(`${SITE}/api/hosted/restore`, {signal: AbortSignal.timeout(4000)})).status; } catch { return 0; } };

const post = (storage, route, body, options) => hosted.call(storage, route, {method: 'POST', body, ...options});

/** Asks for the 6-digit code. -> {ok}, the same for a known and an unknown address, or {ok: false, reason}. */
export async function start(storage, email, options = {}) {
  found = null;
  const key = await hosted.ensureKey(storage, options);
  if (!key.ok) return {ok: false, reason: 'offline'};
  const answer = await post(storage, '/api/hosted/restore/start', {email: String(email || '').trim(), language: notificationLanguage(storage)}, options);
  return answer.ok ? {ok: true} : refused(answer);
}

/** What the found screen says. Pure; no text of the profile leaves this file. */
export function summaryOf({copiedAt = null, config = null, jobs = 0} = {}) {
  const search = config?.search || {}, places = search.locations || {};
  return {copiedAt, profile: !!String(config?.profile || '').trim(), jobs: Number(jobs) || 0, boards: list(config?.boards).length, titles: titlesOf(search).length,
    places: Object.values(places).reduce((sum, value) => sum + list(value).length, 0)};
}

/** The code, and with a full account the computers to take off (`stop`). -> {ok, found: summary | null}, {ok: false, choose: {full, installs}} or {ok: false, reason, left?}. */
export async function verify(storage, {email, code, stop = null}, options = {}) {
  const digits = String(code || '').replace(/\D/g, ''), address = String(email || '').trim();
  if (digits.length !== 6) return {ok: false, reason: 'digits'};
  const answer = await post(storage, '/api/hosted/restore/verify', {email: address, code: digits, ...(Array.isArray(stop) ? {stop: stop.map(String)} : {}), ...await installNames(storage)}, options);
  if (!answer.ok && answer.error === 'choose') return {ok: false, choose: {full: answer.full === true, installs: list(answer.installs)}};
  if (!answer.ok) return refused(answer);
  return take(storage, address, options);
}

/** Takes what the code opened; also the "Try again" after the site could not read it ('later' keeps the code's permit). -> as verify. */
export async function take(storage, email, options = {}) {
  const got = await post(storage, '/api/hosted/restore/take', {}, options);
  if (!got.ok) return refused(got);
  found = got.found ? {email, copiedAt: got.copiedAt, config: got.config, jobs: got.jobs} : null;
  appLog('hosted', 'restore: what our servers hold was read', {found: !!found});
  return {ok: true, found: found && summaryOf(found)};
}

/** Cancel: what was read is dropped, nothing here changed. */
export const drop = () => { found = null; };

// The boards go straight into the store at the addresses the searches read: checking each page again could drop one, and the next copy to our servers would then lose it there too.
async function addBoards(storage, boards, call) {
  const rows = list(await call(storage, 'employers', 'list', {active: null})), names = new Set(rows.map(row => String(row.name).toLowerCase())), known = new Set(rows.flatMap(row => [row.feed, row.careers_url]));
  for (const board of boards) {
    if (known.has(board.url)) continue;
    let name = board.name;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${board.name} ${n}`;
    names.add(name.toLowerCase());
    await call(storage, 'employers', 'upsert', {employer: {name, kind: 'Job board', origin: 'Your list', active: true, careers_url: board.url, feed: board.url, website: `https://${new URL(board.url).hostname}/`,
      added: new Date().toISOString().slice(0, 10)}});
  }
}

/**
 * Restore: writes what was found here, the settings last, so a crash in between leaves a setup that is not finished and never a half profile called done. Then this computer joins the running Always on and pulls the found jobs.
 * `call`: the store (lib/store/engine.js call). `runEngine`: the engine, for the inbox. -> {ok, jobs, kept: true when Notion's profile stayed} or {ok: false, reason}.
 */
export async function apply(storage, {call, runEngine, now = new Date(), ...options}) {
  if (!found) return {ok: false, reason: 'expired'};
  const {email, config, copiedAt} = found, notion = notionInUse(storage);
  // Asked before anything is written: with no answer, Always on would be left off here and the found jobs would not come, and nobody would be told.
  const there = await hosted.call(storage, '/api/hosted/schedule', options), schedule = there.schedule, on = !!schedule && schedule.state !== 'off';
  if (!there.ok) return {ok: false, reason: 'offline'};
  if (config && !notion) {
    await addBoards(storage, list(config.boards), call);
    if (config.search && typeof config.search === 'object') storage.writeText('config/search.json', JSON.stringify(config.search, null, 2) + '\n');   // no search kept there: nothing is written, never the text "undefined"
    if (String(config.profile || '').trim()) saveLocal(storage, {profile: config.profile}, {backup: true});
  }
  const settings = importedSettings(storage.settings(), now);
  const hours = Number.isFinite(schedule?.asked_hours) ? schedule.asked_hours : null;
  storage.saveSettings({setupDone: true, importedAt: settings.importedAt, afterImport: {...settings.afterImport, servers: true}, apply: settings.apply, schedule: {...settings.schedule, ...(on && hours !== null ? {search: hours} : {})},
    hostedSearch: {...hosted.state(storage), on, skipped: false, email, after: 0, copiedAt: copiedAt || now.toISOString(), hoursHeld: 0}});
  found = null;
  let jobs = 0;
  if (on) {
    const pulled = await hosted.pullInbox(storage, runEngine, options).catch(() => ({added: 0}));   // not now: the pull every few minutes brings them
    jobs = pulled.added || 0;
    if (schedule.state === 'on') await hosted.pushSchedule(storage, options);   // this computer is the one that searches count for from now on
  }
  appLog('hosted', 'restored from our servers', {jobs, boards: list(config?.boards).length, notion});
  return {ok: true, jobs, kept: notion};
}

/** Before a first "Turn on Always on" here: whether the account this computer is on already has Always on from another one, so turning it on would write over that copy. -> 'restore' (the site can also give it back),
 *  'replace' (its restore is switched off: a clear 404), false, or null when the site gave no answer (nothing may be sent then).
 *  Why 'replace' (1 Jan 2027): with the restore off this said "nothing there", so a new computer after a lost disk wrote its almost empty profile over the only copy, unasked. */
export async function heldThere(storage, options = {}) {
  const which = await hosted.settleAccount(storage, options), mine = hosted.state(storage);
  if (!hosted.keyOf(storage) || (which !== 'unsure' && (mine.on || mine.copiedAt))) return false;   // unsure: the copy may be the other account's, so it is asked
  const there = await hosted.call(storage, '/api/hosted/schedule', options);
  if (!there.ok) return there.status === 401 || there.status === 404 ? false : null;   // no account, or Always on is closed there: answers too
  if (!there.schedule || there.schedule.state === 'off') return false;
  return await switchSays(options) === 404 ? 'replace' : 'restore';
}

/** The restores on other computers this one was not told about yet: [{id, computer, at}]. `settings.restoresSeen` keeps the ids the person answered. */
export async function notices(storage, options = {}) {
  if (!hosted.state(storage).on) return [];
  const got = await hosted.call(storage, '/api/hosted/restore', options), seen = list(storage.settings().restoresSeen);
  return got.ok ? list(got.restores).filter(one => !seen.includes(one.id)) : [];
}

/** The person's answer to one: `remove` takes that computer off the account first; a failed removal keeps the notice. -> {ok}. */
export async function answerNotice(storage, id, remove, options = {}) {
  if (remove) {
    const gone = await hosted.call(storage, '/api/hosted/restore', {method: 'DELETE', body: {id}, ...options});
    if (!gone.ok && gone.status !== 404) return {ok: false, reason: 'offline'};   // 404: that computer is off already
  }
  storage.saveSettings({restoresSeen: [...list(storage.settings().restoresSeen).filter(one => one !== id), id].slice(-50)});
  return {ok: true};
}
