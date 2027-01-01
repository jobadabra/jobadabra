// What preparing and filling read that no store table holds: the CV and cover-letter files, the search settings and a few switches. This is the one place that
// carries them between this Mac and the account (ONE-DATABASE-API.md "What preparing and filling read"), in both directions, by comparing with what was last carried
// (`carried.json` in the account's cache). The first whole copy is the move's (Backup and restore); this is for later changes, and stands aside while a move is on.
// A new Mac takes the account's; a change here goes up; a file removed there is moved aside here, never deleted.
// Not called yet: nothing chooses the account store. `safe_questions` is Backup and restore's. Guarded by desktop/test/unit/main/store-carry.test.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {keyOf} from '../../renderer/question-filter.js';
import {applyOf} from '../../renderer/apply-settings-model.js';
import {MOVED} from '../desktop-ai-changes.js';
import {fillSettingsOf} from '../fill-settings.js';
import {addedBoards} from '../hosted-search.js';
import {sensitiveForStore} from '../question-verdicts.js';

// The files, by name under the app's folder; a folder's name stands for the files in it that match.
const FILES = ['cv.pdf', 'cv/cv.json', 'cv/import.json', 'cv/style.css', 'cv/cv.docx', 'cv/docx.json', 'cover-letter/letter.json', 'cover-letter/style.json'];
const FOLDERS = [['cv/assets', /./], ['cv/sources', /\.json$/], ['cv/tailored', /\.(json|pdf)$/], ['cover-letter/jobs', /\.(json|pdf)$/]];
const carried = name => FILES.includes(name) || FOLDERS.some(([folder, match]) => name.startsWith(`${folder}/`) && !name.slice(folder.length + 1).includes('/') && match.test(name));
const ASIDE = 'account-removed';

const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const json = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** -> {files: name -> sha256, unread: names (a file, or a folder) that are there but would not be read: a lock, antivirus, a bad disk}. Only "not there" means removed. */
function localFiles(root) {
  const files = new Map(), unread = [], names = [...FILES];
  const or = (name, work) => { try { return work(); } catch (error) { if (error.code !== 'ENOENT') unread.push(name); return null; } };
  for (const [folder] of FOLDERS) names.push(...(or(folder, () => fs.readdirSync(path.join(root, folder), {withFileTypes: true})) || []).filter(each => each.isFile()).map(each => `${folder}/${each.name}`));
  for (const name of names.filter(each => carried(each) && !each.startsWith('.'))) {
    const data = or(name, () => fs.readFileSync(path.join(root, name)));
    if (data) files.set(name, sha(data));
  }
  return {files, unread};
}

/** The rows as this Mac says them now: id -> {data, apply(theirs), join(theirs), empty(data): nothing to say on a first look}. `boards`: the added boards, or undefined. */
function rows(storage, boards) {
  const settings = storage.settings(), verdicts = settings.questionVerdicts || {};
  const fill = fillSettingsOf(settings);
  const placeless = [...Object.keys(verdicts).filter(key => verdicts[key]?.asks && verdicts[key].reuse === 'details' && !verdicts[key].from),
    ...(settings.eligibilityOlder?.lines || []).filter(line => line.about === 'per_job').map(line => keyOf(line.label))];
  const permit = [...Object.keys(verdicts).filter(key => verdicts[key]?.asks), ...placeless];
  const sorted = keys => [...new Set(keys.filter(Boolean))].sort();
  // Never a private line: a question not judged counts as private.
  const lines = (settings.desktopAiChanges || []).filter(each => each.undo === MOVED && !each.undoneAt && !sensitiveForStore(verdicts[keyOf(each.question)]))
    .map(each => ({question: each.question, said: String(each.whole ?? each.after)}));
  const union = (a, b) => [...new Map([...a, ...b].map(each => [JSON.stringify(each), each])).values()];
  return {
    search: {data: json(path.join(storage.dir, 'config', 'search.json')), apply: theirs => storage.writeText(path.join('config', 'search.json'), `${JSON.stringify(theirs, null, 2)}\n`)},
    fill_switches: {data: {acceptConsents: fill.acceptConsents, clickDropdowns: fill.clickDropdowns, allowIneligible: applyOf(settings).allowIneligible},
      apply: theirs => storage.saveSettings({acceptConsents: theirs.acceptConsents === true, clickDropdowns: theirs.clickDropdowns === true,
        apply: {...storage.settings().apply, allowIneligible: theirs.allowIneligible === true}})},
    // These two are what this Mac's AI judged: another Mac's are added to, never replaced.
    permit_questions: {data: {permit: sorted(permit), anyCountry: sorted(placeless)},
      join: theirs => ({permit: sorted([...(theirs.permit || []), ...permit]), anyCountry: sorted([...(theirs.anyCountry || []), ...placeless])})},
    unconfirmed_lines: {data: {lines}, join: theirs => ({lines: union(theirs.lines || [], lines)})},
    // The boards are the store's own records, the same on every Mac of the account; a Mac that has not read them yet says nothing.
    boards: {data: boards ? {boards} : null, empty: data => !data?.boards.length},
  };
}

/** Brings this Mac and the account level. -> {up, down, failed}: names moved each way, and {name, error} for what did not go (tried again next time). */
export async function carry(storage, {call, cache, boards = addedBoards, moving = () => false}) {
  const book = path.join(cache, 'carried.json'), done = {files: {}, rows: {}, ...json(book)};
  const result = {up: [], down: [], failed: []};
  if (moving()) return result;
  const keep = () => { fs.mkdirSync(cache, {recursive: true}); fs.writeFileSync(book, JSON.stringify(done)); };
  const one = async (name, work) => { try { await work(); keep(); } catch (error) { result.failed.push({name, error: String(error?.message || error)}); } };
  try { await call(storage, 'sync', 'refresh'); } catch (error) { result.failed.push({name: 'refresh', error: String(error?.message || error)}); return result; }   // what this Mac holds may be old: nothing is compared

  let listed;
  try { listed = await boards(storage); } catch (error) { result.failed.push({name: 'boards', error: String(error?.message || error)}); }
  for (const [id, row] of Object.entries(rows(storage, listed))) {
    await one(id, async () => {
      const theirs = await call(storage, 'settings', 'get', {id}), last = done.rows[id];
      const mine = !last?.mine && row.empty?.(row.data) ? null : row.data;   // silent until this Mac has had something to say
      const changedHere = mine !== null && !same(mine, last?.mine), changedThere = theirs !== null && !same(theirs, last?.theirs);
      let there = theirs, here = mine;
      if (changedThere && row.apply && !(changedHere && last)) { row.apply(theirs); here = rows(storage, listed)[id].data; result.down.push(id); }
      else if (mine !== null && (changedHere || (changedThere && row.join) || theirs === null)) {
        there = row.join && theirs ? row.join(theirs) : mine;
        if (!same(there, theirs)) { await call(storage, 'settings', 'set', {id, data: there}); result.up.push(id); }
      }
      done.rows[id] = {mine: here, theirs: there};
    });
  }

  let there;
  try { there = await call(storage, 'files', 'list'); } catch (error) { result.failed.push({name: 'files', error: String(error?.message || error)}); return result; }
  const account = new Map(there.filter(file => carried(file.name)).map(file => [file.name, file.sha256]));
  const {files: local, unread} = localFiles(storage.dir);
  result.failed.push(...unread.map(name => ({name, error: 'could not be read'})));
  const skipped = name => unread.some(each => name === each || name.startsWith(`${each}/`));
  for (const name of new Set([...local.keys(), ...account.keys(), ...Object.keys(done.files)].filter(each => !skipped(each)))) {
    const mine = local.get(name), theirs = account.get(name), last = done.files[name], file = path.join(storage.dir, name);
    await one(name, async () => {
      if (mine === theirs) { if (mine) done.files[name] = mine; else delete done.files[name]; return; }
      if (theirs && (mine === last || !last)) {   // new or changed there, untouched here (or this Mac's first look: the account's wins, this one's is kept beside it)
        if (mine && !last) fs.copyFileSync(file, `${file}.before-account`);
        await call(storage, 'files', 'get', {name, path: file});
        done.files[name] = theirs; result.down.push(name);
      } else if (mine && (theirs || mine !== last)) {   // changed here: this Mac's goes up
        await call(storage, 'files', 'put', {name, path: file});
        done.files[name] = mine; result.up.push(name);
      } else if (mine) {   // removed there, unchanged here
        const aside = path.join(storage.dir, ASIDE, name);
        fs.mkdirSync(path.dirname(aside), {recursive: true});
        fs.renameSync(file, aside);
        delete done.files[name]; result.down.push(name);
      } else if (theirs === last) {   // removed here
        await call(storage, 'files', 'delete', {name});
        delete done.files[name]; result.up.push(name);
      }
    });
  }
  return result;
}
