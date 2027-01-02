// What preparing and filling read that no store table holds: the CV and cover-letter files, the search settings and a few switches. This is the one place that
// carries them between this Mac and the account (ONE-DATABASE-API.md "What preparing and filling read"), in both directions, by comparing with what was last carried
// (`carried.json` in the account's cache). The first whole copy is the move's (Backup and restore); this is for later changes, and stands aside while a move is on.
// A new Mac takes the account's; a change here goes up; a file removed there is moved aside here, never deleted.
// Not called yet: nothing chooses the account store. Guarded by desktop/test/unit/main/store-carry.test.js.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {keyOf} from '../../renderer/question-filter.js';
import {applyOf} from '../../renderer/apply-settings-model.js';
import {settingsThatGo} from '../data-sorted.js';
import {MOVED} from '../desktop-ai-changes.js';
import {fillSettingsOf} from '../fill-settings.js';
import {addedBoards} from '../hosted-search.js';
import {writePrivate} from '../private-file.js';
import {agreedWhole} from '../store-consent.js';
import {carryFiles, localFiles, noteList} from './carried-files.js';
import {forget, forgotten} from './forgotten.js';

const BOOK = 'carried.json';

const json = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** -> {files: name -> sha256, unread: names (a file, or a folder) that are there but would not be read: a lock, antivirus, a bad disk}. Only "not there" means removed. */
/** The search row: config/search.json, and the daily applications target from config/preferences.json. The site reads and writes it there (its Focus and the phone's goal button).
 * Why (3 Jan 2027): only search.json went up, so the phone counted toward 5 while the Mac said 20, and a goal set on the phone never reached the Mac. */
function searchRow(storage) {
  const file = name => path.join(storage.dir, 'config', name), write = (name, value) => storage.writeText(path.join('config', name), `${JSON.stringify(value, null, 2)}\n`);
  const search = json(file('search.json')), target = json(file('preferences.json'))?.daily_applications_target;
  return {data: search && target ? {...search, preferences: {daily_applications_target: target}} : search, apply: ({preferences: theirs, ...rest}) => {
    write('search.json', rest);
    const held = json(file('preferences.json'));   // a lost file is left for the account's whole one to come back (lost-settings.js)
    if (held && theirs?.daily_applications_target) write('preferences.json', {...held, daily_applications_target: theirs.daily_applications_target});
  }};
}

/** The rows as this Mac says them now: id -> {data, apply(theirs), join(theirs), empty(data): nothing to say on a first look}. `boards`: the added boards, or undefined. */
function rows(storage, boards) {
  const settings = storage.settings(), verdicts = settings.questionVerdicts || {};
  const fill = fillSettingsOf(settings);
  const placeless = [...Object.keys(verdicts).filter(key => verdicts[key]?.asks && verdicts[key].reuse === 'details' && !verdicts[key].from),
    ...(settings.eligibilityOlder?.lines || []).filter(line => line.about === 'per_job').map(line => keyOf(line.label))];
  const permit = [...Object.keys(verdicts).filter(key => verdicts[key]?.asks), ...placeless];
  const sorted = keys => [...new Set(keys.filter(Boolean))].sort();
  const lines = (settings.desktopAiChanges || []).filter(each => each.undo === MOVED && !each.undoneAt)
    .map(each => ({question: each.question, said: String(each.whole ?? each.after)}));
  const union = (a, b) => [...new Map([...a, ...b].map(each => [JSON.stringify(each), each])).values()];
  return {
    search: searchRow(storage),
    // What would let this computer send more (apply, accountAutomation, "not eligible" too) is never switched on from the account: that takes this computer's own yes.
    fill_switches: {data: {acceptConsents: fill.acceptConsents, clickDropdowns: fill.clickDropdowns, allowIneligible: applyOf(settings).allowIneligible},
      apply: theirs => storage.saveSettings({acceptConsents: theirs.acceptConsents === true, clickDropdowns: theirs.clickDropdowns === true,
        ...(theirs.allowIneligible !== true && {apply: {...storage.settings().apply, allowIneligible: false}})})},
    preferences: {data: plain(settingsThatGo(settings)), empty: data => !Object.keys(data).length,
      apply: theirs => { const own = settingsThatGo(theirs); delete own.apply; delete own.accountAutomation; storage.saveSettings(own); }},   // an account's row can never say which store is the home, or what was agreed
    // These two are what this Mac's AI judged: another Mac's are added to, never replaced.
    permit_questions: {data: {permit: sorted(permit), anyCountry: sorted(placeless)},
      join: theirs => ({permit: sorted([...(theirs.permit || []), ...permit]), anyCountry: sorted([...(theirs.anyCountry || []), ...placeless])})},
    unconfirmed_lines: {data: {lines}, join: theirs => ({lines: union(theirs.lines || [], lines)})},
    // The boards are the store's own records, the same on every Mac of the account; a Mac that has not read them yet says nothing.
    boards: {data: boards ? {boards} : null, empty: data => !data?.boards.length},
  };
}

/** {id: data} of every row that has something to say: what a move sends (lib/server-move.js). */
export const accountRows = (storage, boards) => Object.fromEntries(Object.entries(rows(storage, boards)).filter(([, row]) => row.data !== null && !row.empty?.(row.data)).map(([id, row]) => [id, row.data]));

/** A row as the account keeps it: no empty field of a new row (sent, it would differ for ever). */
export const plain = value => Object.fromEntries(Object.entries(value).filter(([, each]) => each !== null && each !== undefined && each !== ''));

/** What this computer holds at this moment, for bookAfterMove: taken before the move's last comparison, so what is written after it still counts as changed here. */
export function heldNow(storage, boards) {
  const sent = Object.entries(accountRows(storage, boards)).map(([id, data]) => [id, {mine: data, theirs: plain(data)}]);
  const seen = {}, files = Object.fromEntries([...localFiles(storage.dir, seen).files].map(([name, file]) => [name, file.sig]));
  return {files, seen, lists: {}, rows: Object.fromEntries(sent)};
}

/** Right after a whole move: both sides hold what `held` (heldNow) says. Without this, the next look would take a file changed here since for an older one, and the account's would replace it. */
export function bookAfterMove(storage, cache, held) {
  const done = structuredClone(held);
  for (const name of Object.keys(done.files)) noteList(storage, name, done);
  fs.mkdirSync(cache, {recursive: true});
  writePrivate(path.join(cache, BOOK), JSON.stringify(done));
}

/** Whether something here differs from what was last carried: a cheap look that asks nobody. */
export function changedHere(storage, cache) {
  const done = {files: {}, seen: {}, rows: {}, ...json(path.join(cache, BOOK))};
  const local = localFiles(storage.dir, done.seen).files;
  if (forgotten(storage).some(each => !(done.forgotten || []).includes(each))) return true;
  if (local.size !== Object.keys(done.files).length || [...local].some(([name, file]) => done.files[name] !== file.sig)) return true;
  return Object.entries(rows(storage, undefined)).some(([id, row]) => row.data !== null && !row.empty?.(row.data) && !same(row.data, done.rows[id]?.mine));
}

// The account begun anew ("Delete everything" on one computer) ends the move this book was written for. While it is empty, nothing is carried. Once a computer has moved its data there again (a move
// always sends `fill_switches`), this one joins it as a signed-in computer that reads first: the account's version wins and this one's is kept beside it, and a file only here stays here, not sent.
async function joinAnew(storage, call, done, store) {
  if (!await call(storage, 'settings', 'get', {id: 'fill_switches'})) return false;
  const held = new Set((await call(storage, 'files', 'held')).map(file => file.name.replace(/\.piece-\d+-of-\d+$/, '')));
  Object.assign(done, {files: {}, seen: {}, lists: {}, rows: {}, kept: {}, forgotten: [], store});
  for (const [name, file] of localFiles(storage.dir, done.seen).files) {
    if (!held.has(name)) Object.assign(done.files, {[name]: file.sig}), done.kept[name] = true;
  }
  return true;
}

/** This computer's value of a row, kept in the account's cache before the account's replaces it. One file per content: nothing kept is written over. */
function keepAside(cache, id, data) {
  const text = JSON.stringify(data);
  fs.mkdirSync(cache, {recursive: true});
  writePrivate(path.join(cache, `before-account-${id}-${createHash('sha256').update(text).digest('hex').slice(0, 8)}.json`), text);
}

let last = Promise.resolve();

/** Brings this Mac and the account level, one run at a time: the minute's look and the way back share carried.json. -> {up, down, failed}: names moved each way, and {name, error} for what did not go. */
export function carry(storage, options) {
  const run = last.then(() => carryOnce(storage, options));
  last = run.catch(() => {});
  return run;
}

async function carryOnce(storage, {call, cache, boards = addedBoards, moving = () => false, agreed = agreedWhole, prepare}) {
  const book = path.join(cache, BOOK), done = {files: {}, seen: {}, rows: {}, ...json(book)};
  const may = agreed(storage) === true;   // without the yes to the words that say everything goes, nothing of this computer's goes up
  const result = {up: [], down: [], failed: []};
  if (moving()) return result;
  const keep = () => { fs.mkdirSync(cache, {recursive: true}); writePrivate(book, JSON.stringify(done)); };
  const one = async (name, work) => { try { await work(); keep(); } catch (error) { result.failed.push({name, error: String(error?.message || error)}); } };
  // An account that was not read is never taken for an empty one: nothing is compared, moved or sent, and the next look tries again. refresh answers false, without throwing, when the site is not reached, the data is not there or this computer was signed out.
  try { if (await call(storage, 'sync', 'refresh') !== true) throw new Error('the account could not be read'); } catch (error) { result.failed.push({name: 'refresh', error: String(error?.message || error)}); return result; }

  const store = await call(storage, 'sync', 'store');
  if (done.store && store && store !== done.store) {
    let joined = false;
    await one('move', async () => { joined = await joinAnew(storage, call, done, store); if (!joined) throw new Error('the account began anew and is still empty: nothing is carried yet'); });
    if (!joined) return result;
  }
  done.store = store || done.store;

  let listed;
  try { listed = await boards(storage); } catch (error) { result.failed.push({name: 'boards', error: String(error?.message || error)}); }
  for (const [id, row] of Object.entries(rows(storage, listed))) {
    await one(id, async () => {
      const theirs = await call(storage, 'settings', 'get', {id}), last = done.rows[id];
      const mine = !last?.mine && row.empty?.(row.data) ? null : row.data;   // silent until this Mac has had something to say
      const changedHere = mine !== null && !same(mine, last?.mine), changedThere = theirs !== null && !same(theirs, last?.theirs);
      let there = theirs, here = mine;
      if (changedThere && row.apply && !(changedHere && last)) {
        if (!last && mine !== null && !same(mine, theirs)) keepAside(cache, id, mine);   // no record of it (lost, or damaged): it may be a change not yet sent
        row.apply(theirs); here = rows(storage, listed)[id].data; result.down.push(id);
      }
      else if (may && mine !== null && (changedHere || (changedThere && row.join) || theirs === null)) {
        there = row.join && theirs ? row.join(theirs) : mine;
        if (!same(there, theirs)) { await call(storage, 'settings', 'set', {id, data: there}); result.up.push(id); }
      }
      done.rows[id] = {mine: here, theirs: there};
    });
  }

  // What was deleted, both ways: the other Macs' deletes are honoured here, and this Mac's are told. Not one of rows(): a move sends none.
  await one('forgotten', async () => {
    const theirs = (await call(storage, 'settings', 'get', {id: 'forgotten'}))?.entries || [];
    forget(storage, ...theirs);
    const all = forgotten(storage);
    if (may && all.some(each => !theirs.includes(each))) await call(storage, 'settings', 'set', {id: 'forgotten', data: {entries: all}});
  });
  done.forgotten = forgotten(storage);
  await carryFiles(storage, {call, done, gone: done.forgotten, may, result, one});
  if (may && prepare) await one('prepare_inputs', () => prepare(storage, {call}));   // after the files: the CV they are read from is there first
  keep();
  return result;
}
