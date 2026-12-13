// An optional large part the app downloads on first use (LibreOffice, Jobadabra's browser): one download at a time into its own folder, each step
// sent to the window (`<event>` {step, share, bytes, total, started, resumed, error}), Cancel, a failure said (never thrown at the person), and a part
// already there counts as ready. Never in the installer (CLAUDE.md "Large optional parts download on first use").
// Invariants: a running download is named by the quit question (lib/critical.js), and one the person asked for that is not there yet is written down (`<dir>.wanted`), so resume() starts it again at the next
// start. Why (14 Dec 2026, owner: "I quit the app during download. It should have stopped with a prompt. Now, when reopening the app, the download did not finish"): it lived in memory only, so neither knew of it.
// Guards: test/unit/main/optional-addon.test.js, test/unit/main/office-addon.test.js, test/unit/main/background-browser-download.test.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import * as critical from './critical.js';

/** The note beside `dir` that says the person asked for this part: 'first' or 'again' (a fresh copy of one that is there). A note that cannot be written costs only the restart by itself. */
function noteOf(dir) {
  const file = `${dir}.wanted`;
  const quiet = work => { try { return work(); } catch { return ''; } };
  return {read: () => quiet(() => fs.readFileSync(file, 'utf8')), clear: () => quiet(() => fs.rmSync(file, {force: true})),
    write: kind => quiet(() => { fs.mkdirSync(path.dirname(dir), {recursive: true}); fs.writeFileSync(file, kind); })};
}

/** The download's own temporary folder, the same one at every start: what a quit left half done is found and deleted. */
function tempOf(dir) {
  const folder = path.join(os.tmpdir(), `jobadabra-${path.basename(dir)}-${createHash('sha256').update(dir).digest('hex').slice(0, 12)}`);
  const empty = () => { try { fs.rmSync(folder, {recursive: true, force: true}); } catch { /* a disk image still mounted from a killed unpack: the system lets go of it at the next restart */ } };
  return {folder, empty, fresh: () => { empty(); fs.mkdirSync(folder, {recursive: true}); return folder; }};
}

/**
 * One add-on's state/start/resume/cancel. find(dir) -> path or null; install(dir, {signal, onProgress, work}) -> path. label: its name in the quit question (i18n/catalogs/quit-labels.js).
 * notice: the toast shown when a download starts by a press; onFirst(): the part is there for the first time.
 */
export function optionalAddon({dir, event, label, notice = null, toWindow = () => {}, toast = () => {}, install, find, onFirst = () => {}, now = Date.now}) {
  let state = {step: 'none'}, controller = null, running = null;
  const note = noteOf(dir), temp = tempOf(dir);
  const tell = next => { state = next; toWindow(event, state); };
  // Download and unpack once; a second call while one runs gets the same promise. again: a fresh copy although one is there. -> the part's path, or null (failed or cancelled)
  function start({again = false, resumed = false} = {}) {
    if (running) return running;
    const have = find(dir);
    if (have && !again) return Promise.resolve(have);
    controller = new AbortController();
    const signal = controller.signal, about = {started: now(), ...(resumed ? {resumed} : {})};
    note.write(have ? 'again' : 'first');
    tell({step: 'download', share: 0, bytes: 0, total: 0, ...about});
    if (notice && !resumed) toast(notice);   // the window says the resumed one itself, once it is open (renderer/pages/apply-browser.js, office-progress.js)
    const work = Promise.resolve(install(dir, {signal, work: temp.fresh(), onProgress: step => tell({...step, ...about})}));
    // A Cancel is an answer, not a failure: "Quit when done" goes on after it, and stays open after a download that failed.
    running = critical.during(label, () => work.catch(error => { if (signal.aborted) return null; throw error; })).then(file => {
      controller = running = null;
      temp.empty();
      if (!file) { tell({step: 'cancelled'}); return null; }
      note.clear();
      tell({step: 'ready'});
      if (!have) onFirst();
      return file;
    }, error => {
      controller = running = null;
      temp.empty();
      tell({step: 'failed', error: String(error?.message || error).slice(0, 200), ...(resumed ? {resumed} : {})});
      return null;
    });
    return running;
  }
  return {
    // -> {step: 'ready'} when the part is there and no fresh copy is on its way, else the last step seen ('none', 'download', ..., 'failed', 'cancelled')
    state: () => (!running && find(dir) ? {step: 'ready'} : state),
    path: () => find(dir),
    start,
    /** At the app's start: the download a quit (or a crash, or no network) left unfinished begins again. -> its promise, or null when there is none. */
    resume() {
      const wanted = note.read();
      if (!wanted) return null;
      if (wanted !== 'again' && find(dir)) { note.clear(); return null; }
      return start({again: true, resumed: true});
    },
    /** The person's no: the download stops, and the next start does not bring it back. */
    cancel() { note.clear(); controller?.abort(); },
  };
}
