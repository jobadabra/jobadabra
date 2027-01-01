// The copy offered before an interview or a recording is deleted (owner, 1 Jan 2027): a folder where the person picks, with the audio, the words and what it was, in files that open without Jobadabra.
// Invariants: nothing is overwritten (a taken name gets a number); every file is read back and compared, and a copy that fails leaves no half folder; nothing here deletes the interview.
// Guard: test/unit/main/interview-copy.test.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as interviews from './interviews.js';
import {belongs} from './recording-tag.js';
import * as engine from './store/engine.js';

const PIECE = /\.piece-(\d+)-of-(\d+)$/;

/** -> "<title> <date>" as a folder name any computer takes. */
export function folderName(title, date) {
  const clean = String(title || '').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 100).trim();
  return [clean || 'Interview', /^\d{4}-\d\d-\d\d/.exec(date || '')?.[0]].filter(Boolean).join(' ');
}

/** -> the names (relative, "/") of the recordings kept here that a delete of this interview takes. */
async function localRecordings(storage, pageId, call) {
  const ids = (await call(storage, 'interviews', 'list')).map(each => String(each.id));
  const dir = storage.path('recordings');
  return (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter(name => belongs(name, pageId, ids) === 'delete');
}

const freeBytes = dir => { const at = fs.statfsSync(dir); return at.bavail * at.bsize; };
function mustFit(dir, bytes, free) { if (free(dir) < bytes + 10_000_000) throw Object.assign(new Error('not enough room on the disk'), {code: 'ENOSPC'}); }

// A large recording lies on the account in pieces: they are joined in their own order, only a whole set, each as the account lists it.
async function joinPieces(storage, base, parts, call) {
  const file = storage.path(base), half = `${file}.private-tmp`, one = `${half}-piece`;
  if (fs.existsSync(file)) return;
  const numbered = parts.map(({name, sha256}) => ({name, sha256, at: Number(PIECE.exec(name)?.[1] || 1), of: Number(PIECE.exec(name)?.[2] || 1)})).sort((a, b) => a.at - b.at);
  if (numbered.some((part, i) => part.at !== i + 1 || part.of !== numbered.length)) throw new Error('not every piece is there');
  try {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.rmSync(half, {force: true});
    for (const {name, sha256} of numbered) {
      if (!await call(storage, 'files', 'get', {name, path: one})) throw new Error('not there any more');
      if (sha256 && sha(one) !== sha256) throw new Error('not what the account lists');
      fs.appendFileSync(half, fs.readFileSync(one));
    }
    fs.renameSync(half, file);
  } finally { fs.rmSync(half, {force: true}); fs.rmSync(one, {force: true}); }
}

// Recordings this computer lacks and the account holds are brought here before anything is said or copied. One that cannot be brought does not stop the
// others. -> whether one the account lists may still not be here: a fetch failed, or the account could not be asked.
async function fetchRecordings(storage, pageId, call, free) {
  const whole = new Map();
  try {
    const ids = (await call(storage, 'interviews', 'list')).map(each => String(each.id));
    for (const held of await call(storage, 'files', 'list') || []) {
      const {name} = held, base = name.replace(PIECE, '');
      if (!base.startsWith('recordings/') || base.includes('..') || belongs(path.posix.basename(base), pageId, ids) !== 'delete') continue;
      whole.set(base, [...(whole.get(base) || []), held]);
    }
    mustFit(storage.dir, [...whole].filter(([base]) => !fs.existsSync(storage.path(base))).flatMap(([, parts]) => parts).reduce((sum, part) => sum + (part.size || 0), 0), free);
  } catch { return true; }
  let lacking = false;
  for (const [base, parts] of whole) await joinPieces(storage, base, parts, call).catch(() => { lacking = true; });
  return lacking;
}

// A recording kept by this computer: its folder's name is a plain id, never a path.
function draftOf(storage, draftId) {
  const meta = /^[\w-]+$/.test(String(draftId)) && interviews.get(storage, draftId);
  if (!meta) throw new Error('the recording could not be read');
  return meta;
}

// The saved interview's own words, notes and audio.
async function savedPart(storage, pageId, job, call) {
  const record = await call(storage, 'interviews', 'get', {interview_id: String(pageId)});
  if (!record?.id) throw new Error('the interview could not be read');
  const date = record.at || record.created_at || '';
  const files = (await localRecordings(storage, pageId, call)).map(name => storage.path(path.join('recordings', name)));
  return {title: record.title, date, files, recorded: record.input === 'Recording', missing: record.input === 'Recording' && !files.length, partial: false,
    texts: {'transcript.txt': record.transcript || '', 'review-and-notes.md': record.review || '', 'interview.txt': [record.title, date.slice(0, 10), record.round, job].filter(Boolean).join('\n')}};
}

/** What there is to copy -> {title, date, texts: {file name: words}, files: [paths], missing: there was audio and none is here}. A recording that was saved
 * has both its own files and the saved interview's. It throws when either cannot be read. */
async function gather(storage, {pageId, draftId, job = ''}, call) {
  if (!draftId) return savedPart(storage, pageId, job, call);
  const meta = draftOf(storage, draftId);
  const named = [meta.file, meta.callFile].filter(Boolean), here = named.map(name => storage.path(path.join('interviews', draftId, name))).filter(file => fs.existsSync(file));
  const saved = meta.pageId ? await savedPart(storage, meta.pageId, job, call) : null;
  const words = interviews.transcript(storage, draftId) || saved?.texts['transcript.txt'] || '';
  const files = [...here, ...(saved?.files || [])];
  const recorded = meta.kind === 'audio' || !!saved?.recorded;
  return {title: meta.title, date: meta.createdAt, files, recorded, missing: recorded && !files.length, partial: !!here.length && here.length < named.length,
    texts: {...saved?.texts, 'transcript.txt': words, 'interview.txt': saved?.texts['interview.txt'] || [meta.title, meta.createdAt].filter(Boolean).join('\n')}};
}

// -> whether a recording the account holds may still not be here.
async function level(storage, what, call, free) {
  const pageId = what.draftId ? draftOf(storage, what.draftId).pageId : what.pageId;
  return storage.settings().store === 'server' && pageId ? fetchRecordings(storage, pageId, call, free) : false;
}

/** Said before the person chooses. -> {missing: there was audio and none can be had, so a copy holds the words only, accountToo: a delete reaches the others}. */
export async function copyInfo(storage, what, {call = engine.call, free = freeBytes} = {}) {
  const lacking = await level(storage, what, call, free);
  const found = await gather(storage, what, call);
  return {missing: found.missing || (lacking && found.recorded && !found.files.length), accountToo: storage.settings().store === 'server'};
}

function sha(file) {
  const hash = crypto.createHash('sha256'), block = Buffer.alloc(1 << 20), handle = fs.openSync(file, 'r');
  try { for (let read; (read = fs.readSync(handle, block, 0, block.length, null));) hash.update(block.subarray(0, read)); } finally { fs.closeSync(handle); }
  return hash.digest('hex');
}

function newFolder(parent, name) {
  for (let n = 1; ; n++) {
    const folder = path.join(parent, n === 1 ? name : `${name} ${n}`);
    try { fs.mkdirSync(folder); return folder; } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
}

/** Writes the copy under `parent` and reads it back. -> the folder. It throws, leaving nothing, when any file is not written whole, the disk has no room,
 * or audio is lacking: only where all of it is and the person was told so (`what.textOnly`) are the words saved alone. Part of the audio is never saved. */
export async function saveCopy(storage, what, parent, {call = engine.call, free = freeBytes} = {}) {
  const lacking = await level(storage, what, call, free);
  const {title, date, texts, files, recorded, missing, partial} = await gather(storage, what, call);
  const short = (lacking && (recorded || files.length)) || partial || missing;
  if (short && (files.length || !what.textOnly)) throw new Error('a recording is not here');
  mustFit(parent, files.reduce((sum, file) => sum + fs.statSync(file).size, 0) + Object.values(texts).join('').length * 4, free);
  const folder = newFolder(parent, folderName(title, date));
  try {
    for (const [name, words] of Object.entries(texts)) {
      if (!words) continue;
      fs.writeFileSync(path.join(folder, name), words);
      if (fs.readFileSync(path.join(folder, name), 'utf8') !== words) throw new Error(`${name} was not written whole`);
    }
    for (const file of files) {
      const to = path.join(folder, path.basename(file));
      fs.copyFileSync(file, to, fs.constants.COPYFILE_EXCL);
      if (sha(to) !== sha(file)) throw new Error('a recording was not written whole');
    }
    return folder;
  } catch (error) {
    fs.rmSync(folder, {recursive: true, force: true});
    throw error;
  }
}
