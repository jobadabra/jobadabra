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

// Recordings this computer lacks and the account holds are brought here before anything is said or copied; a large one lies there in pieces.
async function fetchRecordings(storage, pageId, call) {
  const ids = (await call(storage, 'interviews', 'list')).map(each => String(each.id));
  const whole = new Map();
  for (const {name} of await call(storage, 'files', 'list') || []) {
    const base = name.replace(PIECE, '');
    if (!base.startsWith('recordings/') || base.includes('..') || belongs(path.posix.basename(base), pageId, ids) !== 'delete') continue;
    whole.set(base, [...(whole.get(base) || []), name]);
  }
  for (const [base, parts] of whole) {
    const file = storage.path(base), half = `${file}.private-tmp`, one = `${half}-piece`;
    if (fs.existsSync(file) || (PIECE.test(parts[0]) && parts.length !== Number(PIECE.exec(parts[0])[2]))) continue;
    try {
      fs.mkdirSync(path.dirname(file), {recursive: true});
      fs.rmSync(half, {force: true});
      for (const part of parts.sort()) {
        if (!await call(storage, 'files', 'get', {name: part, path: one})) throw new Error('not there any more');
        fs.appendFileSync(half, fs.readFileSync(one));
      }
      fs.renameSync(half, file);
    } finally { fs.rmSync(half, {force: true}); fs.rmSync(one, {force: true}); }
  }
}

/** What there is to copy -> {title, date, texts: {file name: words}, files: [paths], missing: there was audio and none is here}. It throws when the interview cannot be read. */
async function gather(storage, {pageId, draftId, job = ''}, call) {
  if (draftId) {
    const meta = interviews.get(storage, draftId);
    if (!meta) throw new Error('the recording could not be read');
    const here = [meta.file, meta.callFile].filter(Boolean).map(name => storage.path(path.join('interviews', draftId, name))).filter(file => fs.existsSync(file));
    return {title: meta.title, date: meta.createdAt, texts: {'transcript.txt': interviews.transcript(storage, draftId) || '', 'interview.txt': [meta.title, meta.createdAt].filter(Boolean).join('\n')},
      files: here, missing: meta.kind === 'audio' && !here.length};
  }
  const record = await call(storage, 'interviews', 'get', {interview_id: String(pageId)});
  if (!record?.id) throw new Error('the interview could not be read');
  const date = record.at || record.created_at || '';
  const files = (await localRecordings(storage, pageId, call)).map(name => storage.path(path.join('recordings', name)));
  return {title: record.title, date, files, missing: record.input === 'Recording' && !files.length,
    texts: {'transcript.txt': record.transcript || '', 'review-and-notes.md': record.review || '', 'interview.txt': [record.title, date.slice(0, 10), record.round, job].filter(Boolean).join('\n')}};
}

/** Said before the person chooses. -> {missing: the copy would have the text only, accountToo: a delete reaches the other computers}. */
export async function copyInfo(storage, what, {call = engine.call} = {}) {
  const accountToo = storage.settings().store === 'server';
  if (accountToo && what.pageId) await fetchRecordings(storage, what.pageId, call).catch(() => {});   // not fetched: it is then said to be missing
  return {missing: (await gather(storage, what, call)).missing, accountToo};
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

/** Writes the copy under `parent` and reads it back. -> the folder. It throws, leaving nothing, when any file is not written whole. */
export async function saveCopy(storage, what, parent, {call = engine.call} = {}) {
  const {title, date, texts, files} = await gather(storage, what, call);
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
