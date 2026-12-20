// The files the person chose by hand for a hidden form (its live view's file chooser), kept beside the form so a refill puts back THEIR file, never the kit's in its place.
// Why (20 Dec 2026, coordinator 27, "the wrong file sent to an employer"): only the page held the chosen file, so a form filled again got the kit's CV and Full automation could send it.
// Invariant: a file counts as in the form only when the page itself was read holding it (name and size, `seen`); until then it is `left`, and the one Submit gate sends nothing
// (background-apply-store.js reserve). On this computer only; dropped with the form (lib/kept-forms.js). Guard: test/guards/safety/own-file-kept.test.js.
import fs from 'node:fs';
import path from 'node:path';
import {writePrivate} from './private-file.js';

const MAX_BYTES = 15 * 1024 * 1024, MAX_FILES = 10, SESSION = /^[\w-]{1,64}$/;   // a larger file is named but not copied: the form then waits for the person to choose it again
const TYPES = {'.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
const sameSlot = (one, other) => one.slot === other.slot && one.label === other.label;

/** `addressOf`: a job address's identity (kept-questions.js has the same). The files in `folder`, one folder per session: add, adopt, seen, unsee, left, forJob, forget, sweep. */
export function createKeptFiles(folder, {addressOf, now = Date.now}) {
  const dir = session => (folder && SESSION.test(String(session || '')) ? path.join(folder, session) : '');
  const load = session => { try { const kept = JSON.parse(fs.readFileSync(path.join(dir(session), 'files.json'), 'utf8')); return kept?.version === 1 ? kept : null; } catch { return null; } };
  const write = (session, kept) => writePrivate(path.join(dir(session), 'files.json'), JSON.stringify(kept));
  const forget = session => { if (dir(session)) fs.rmSync(dir(session), {recursive: true, force: true}); };
  // A file that cannot be copied is still named, so the refilled form waits for it instead of going on without it.
  function copied(session, from, name) {
    try {
      const {size} = fs.statSync(from);
      if (size > MAX_BYTES) return {size, copy: ''};
      writePrivate(path.join(dir(session), name), fs.readFileSync(from));
      return {size, copy: name};
    } catch { return {size: -1, copy: ''}; }
  }
  /** The person put the file at `from` into the slot {slot, label} of `session`'s page: copied now, as the one on their disk can change or go. A second choice for the slot replaces the first. */
  function add(session, jobUrl, {slot = '', label = ''}, from) {
    if (!dir(session) || !addressOf(jobUrl)) return null;
    const at = now(), old = load(session), where = {slot: String(slot).slice(0, 200), label: String(label).slice(0, 160)};
    fs.mkdirSync(dir(session), {recursive: true, mode: 0o700});
    const {size, copy} = copied(session, from, `${at}-${(old?.files || []).length}.bin`);
    const entry = {...where, name: path.basename(from), type: TYPES[path.extname(from).toLowerCase()] || 'application/octet-stream', size, copy, seen: true};
    const files = [...(old?.files || []).filter(each => !sameSlot(each, where)), entry].slice(-MAX_FILES);
    write(session, {version: 1, session, jobUrl, at, files});
    for (const name of fs.readdirSync(dir(session))) if (name.endsWith('.bin') && !files.some(each => each.copy === name)) fs.rmSync(path.join(dir(session), name), {force: true});
    return entry;
  }
  const change = (session, next) => { const kept = load(session); if (kept) write(session, {...kept, files: kept.files.map(next)}); };
  /** The page as read (live.mjs SNAPSHOT files: [{slot, name, size}]): a slot that holds its file says so, one that holds another says it does not; an empty or absent slot says nothing. */
  const seen = (session, held) => change(session, each => {
    const there = (held || []).filter(one => one.slot === each.slot && one.name);
    return each.slot && there.length === 1 ? {...each, seen: there[0].name === each.name && there[0].size === each.size} : each;
  });
  /** The form opens again: none of its files is in the new page yet. */
  const unsee = session => change(session, each => ({...each, seen: false}));
  /** The names of the chosen files not known to be in the form; a list that cannot be read counts as one (''). */
  const left = session => {
    const kept = load(session);
    return kept ? kept.files.filter(each => !each.seen).map(each => each.name) : dir(session) && fs.existsSync(dir(session)) ? [''] : [];
  };
  const sessions = () => { try { return fs.readdirSync(folder); } catch { return []; } };
  const newest = key => (key ? sessions().map(load).filter(each => each && addressOf(each.jobUrl) === key).sort((a, b) => b.at - a.at)[0] || null : null);
  /**
   * The job starts again as a new session: the files chosen for it move there, none known to be in its page yet. A session with files of its own keeps those.
   * Why (Codex on #4984, 20 Dec 2026): "Fill it again" ends the old session before the new one starts, so the chosen file went with it and the kit's CV could be sent.
   */
  function adopt(session, jobUrl) {
    const kept = dir(session) && !fs.existsSync(dir(session)) ? newest(addressOf(jobUrl)) : null;
    if (!kept) return;
    fs.renameSync(dir(kept.session), dir(session));
    write(session, {...kept, session, files: kept.files.map(each => ({...each, seen: false}))});
  }
  /** The newest form of this very job: its files for the fill, [{slot, label, name, type, data: base64, or '' when no copy was kept}]. */
  function forJob(jobUrl) {
    const kept = newest(addressOf(jobUrl));
    const data = file => { try { return file ? fs.readFileSync(path.join(dir(kept.session), file)).toString('base64') : ''; } catch { return ''; } };
    return (kept?.files || []).map(({slot, label, name, type, copy}) => ({slot, label, name, type, data: data(copy)}));
  }
  /** Drops the files of every session not written to for `keepMs`, or unreadable. */
  const sweep = keepMs => { for (const session of sessions()) { const kept = load(session); if (!kept || now() - kept.at >= keepMs) forget(session); } };
  return {add, adopt, seen, unsee, left, forJob, forget, sweep};
}
