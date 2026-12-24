// The CV that is in a form, opened from its name in the drawer, before Send and after it: found by the name the page or the record shows, among the files a form of this job can have been given.
// Invariant: a file changed after the Send is not the one the site got, so it is not offered; the page never names a path, only a name looked up in this list. Order: as the fill picks (server-contact.js me).
// Guard: test/unit/main/form-file.test.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as cv from './cv.js';
import {keptFormsFor} from './kept-forms.js';
import {writePrivate} from './private-file.js';

const sentAt = ({submittedAt, humanSubmittedAt, receiptAt} = {}) => submittedAt || humanSubmittedAt || receiptAt || Infinity;
const unchangedSince = (file, at) => { try { return fs.statSync(file).mtimeMs <= at; } catch { return false; } };

/** -> [{name, own: true, data} (chosen by hand, kept while the form is) | {name, file}] for the job at `url`, the first of a name being the one that went in. */
export function filesOf(storage, {url = '', background} = {}, {kept = () => keptFormsFor(storage).files.forJob(url), tailored = () => cv.forUrl(storage, url)} = {}) {
  const at = sentAt(background), record = url ? tailored() : null, name = storage.settings().cvName || 'CV.pdf', word = cv.currentDocx(storage);
  const ours = [...(record ? [{name: cv.finalName(storage, record), file: cv.pdfPath(storage, record.job.code)}] : []), {name: cv.pdfNameOf(name), file: storage.path('cv.pdf')}, ...(word ? [{name: cv.wordNameOf(name), file: word}] : [])];
  return [...(url ? kept() : []).filter(each => each.data).map(each => ({name: each.name, own: true, data: each.data})), ...ours.filter(each => unchangedSince(each.file, at))];
}

/** formFiles(session) -> the names that can be opened; formFileOpen(session, name) -> {ok}. `item(session)`: its run {url, background}. */
export function registerFormFile({DEMO = false, ipcMain, storage, shell, item, log = () => {}}) {
  const list = session => { const run = DEMO ? null : item(String(session || '')); return run ? filesOf(storage, run) : []; };
  ipcMain.handle('formFiles', (_, session) => list(session).map(each => each.name));
  ipcMain.handle('formFileOpen', async (_, session, name) => {
    const found = list(session).find(each => each.name === name);
    if (!found) return {ok: false};
    let file = found.file;
    if (found.own) {   // kept without its name beside the form: opened as a copy under the name the person knows
      file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jobadabra-open-')), path.basename(found.name));
      writePrivate(file, Buffer.from(found.data, 'base64'));
    }
    const failed = await shell.openPath(file);
    log('apply', 'the CV of a form opened from the drawer', {session: String(session).slice(0, 16), ok: !failed, own: !!found.own});
    return {ok: !failed};
  });
}
