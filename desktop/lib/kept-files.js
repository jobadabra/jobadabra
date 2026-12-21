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

/** `addressOf`: a job address's identity (kept-questions.js has the same). The files in `folder`, one folder per session: add, adopt, has, seen, emptied, unsee, left, forJob, forget, sweep. */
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
    write(session, {version: 1, session, jobUrl, at, files, held: [...(old?.held || []).filter(each => !sameSlot(each, where)), where]});   // the slot now holds a file (emptied)
    for (const name of fs.readdirSync(dir(session))) if (name.endsWith('.bin') && !files.some(each => each.copy === name)) fs.rmSync(path.join(dir(session), name), {force: true});
    return entry;
  }
  const change = (session, next) => { const kept = load(session); if (kept) write(session, {...kept, files: kept.files.map(next)}); };
  /**
   * The page as read (live.mjs SNAPSHOT files: [{slot, label, name, size}]): a slot that holds its file says so, one that is empty or holds another says it does not; a slot
   * that is not on this step says nothing. Why (Codex on #4984, 20 Dec 2026): an empty one said nothing too, so a confirmed file the page then cleared still counted and Full automation could send without it.
   * A slot is found as the refill finds it (extension/page/upload.js placesOf): by id or name, else by its title, and only when exactly one answers to it. Why (Codex on #4984, 20 Dec 2026): a file
   * put back by its title was never known to be there, so Full automation waited for the person for nothing.
   */
  const seen = (session, held) => change(session, each => {
    if (each.cleared) return each;   // a slot the person emptied is never in the form: it waits for them (emptied)
    const only = found => (found.length === 1 ? found[0] : null), page = held || [], holds = one => one.name === each.name && one.size === each.size;
    const byId = page.filter(one => each.slot && one.slot === each.slot), byTitle = page.filter(one => each.label && one.label === each.label), there = only(byId) || only(byTitle);
    if (there) return {...each, seen: holds(there)};
    const alike = [...byId, ...byTitle];   // several answer to it: they confirm nothing, but none holding the file means it is gone
    return alike.length && !alike.some(holds) ? {...each, seen: false} : each;
  });
  const slotOf = ({slot = '', label = ''}) => ({slot: String(slot).slice(0, 200), label: String(label).slice(0, 160)});
  /**
   * One read of the page's file slots (live.mjs SNAPSHOT files: [{slot, label, name, size, emptied}]): which hold a file is kept (`held`). A slot that held one at the last read and is read empty
   * while the form was the person's (`byPerson`) is one they emptied, but only when the page says the very input that held it is empty now (`emptied`): a page that loaded again, or a step it drew
   * anew, has new inputs and says nothing. Why (Claude review on #5031): a count of the text answers read empty could not tell a reload on a form with fewer than two of them.
   * Kept as `cleared`, so no fill puts a file there (forJob) and the one Submit gate waits for them (left). A file back in that slot, or one they choose for it (add), ends it.
   * Why (20 Dec 2026, ae on #5008, coordinator 27): files went by their own list, so "Fill it again" put our CV back into a field the person had emptied on purpose. Guard: test/guards/safety/own-file-kept.test.js.
   */
  function emptied(session, jobUrl, page, {byPerson = false} = {}) {
    if (!dir(session) || !Array.isArray(page)) return;
    const old = load(session), was = old?.held || [], held = page.filter(one => one.name).map(slotOf), on = (list, one) => list.some(each => sameSlot(each, one));
    const gone = byPerson ? page.filter(one => !one.name && one.emptied === true).map(slotOf).filter(one => on(was, one)) : [];
    const files = [...(old?.files || []).filter(each => !on(gone, each) && !(byPerson && each.cleared && on(held, each))),
      ...gone.map(one => ({...one, name: '', type: '', size: 0, copy: '', seen: false, cleared: true}))].slice(-MAX_FILES);
    if (!old && (!held.length || fs.existsSync(dir(session)))) return;   // a list that cannot be read stays as it is: what they chose is unknown and the Submit gate waits (left)
    fs.mkdirSync(dir(session), {recursive: true, mode: 0o700});
    write(session, {version: 1, session, jobUrl: old?.jobUrl || jobUrl, at: old?.at ?? now(), files, held});
  }
  /** The form opens again: none of its files is in the new page yet. */
  const unsee = session => change(session, each => ({...each, seen: false}));
  /** The names of the chosen files not known to be in the form; a list that cannot be read counts as one (''). */
  const left = session => {
    const kept = load(session);
    return kept ? kept.files.filter(each => !each.seen).map(each => each.name) : dir(session) && fs.existsSync(dir(session)) ? [''] : [];
  };
  const sessions = () => { try { return fs.readdirSync(folder); } catch { return []; } };
  const newest = key => (key ? sessions().map(load).filter(each => each?.files?.length && addressOf(each.jobUrl) === key).sort((a, b) => b.at - a.at)[0] || null : null);
  /**
   * The job starts again as a new session: the files chosen for it move there, none known to be in its page yet. A session with files of its own keeps those.
   * Why (Codex on #4984, 20 Dec 2026): "Fill it again" ends the old session before the new one starts, so the chosen file went with it and the kit's CV could be sent.
   */
  function adopt(session, jobUrl) {
    const kept = dir(session) && !fs.existsSync(dir(session)) ? newest(addressOf(jobUrl)) : null;
    if (!kept) return;
    fs.renameSync(dir(kept.session), dir(session));
    write(session, {...kept, session, files: kept.files.map(each => ({...each, seen: false})), held: []});   // a new page: what it holds is read again
  }
  /** Whether a file was chosen by hand for this very job. */
  const has = jobUrl => !!newest(addressOf(jobUrl))?.files.length;
  /** The newest form of this very job: its files for the fill, [{slot, label, name, type, data: base64, or '' when no copy was kept}], and {slot, label, cleared: true} for a slot the person emptied. */
  function forJob(jobUrl) {
    const kept = newest(addressOf(jobUrl));
    const data = file => { try { return file ? fs.readFileSync(path.join(dir(kept.session), file)).toString('base64') : ''; } catch { return ''; } };
    return (kept?.files || []).map(({slot, label, name, type, copy, cleared}) => (cleared ? {slot, label, name: '', type: '', data: '', cleared: true} : {slot, label, name, type, data: data(copy)}));
  }
  /** Drops the files of every session not written to for `keepMs`, or unreadable. */
  const sweep = keepMs => { for (const session of sessions()) { const kept = load(session); if (!kept || now() - kept.at >= keepMs) forget(session); } };
  return {add, adopt, has, seen, emptied, unsee, left, forJob, forget, sweep};
}
