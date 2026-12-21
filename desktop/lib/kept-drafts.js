// What the person picked or typed in a session's drawer and nothing has taken yet, one file per session, so it shows again after a switch, a page change or a restart (A112).
// A draft of that application only: it becomes a saved answer only by Continue, as before. Beside the kept form (lib/kept-forms.js, which drops both together). Guard: test/unit/main/kept-drafts.test.js.
import fs from 'node:fs';
import path from 'node:path';
import {dropPrivate, writePrivate} from './private-file.js';

const MAX_DRAFTS = 200, MAX_VALUE = 100_000, SESSION = /^[\w-]{1,64}$/;   // the longest answer a form's checkbox group can encode to is about half of this

/**
 * The drafts in `folder`: of(session) -> {question: value}; put(session, question, value|null, was) -> whether it is kept; '' is a cleared answer, null takes the draft back, and only while it still says `was`
 * (an older write's result never takes back a newer pick). forget; sweep.
 */
export function createKeptDrafts(folder, {now = Date.now} = {}) {
  const file = session => (folder && SESSION.test(String(session || '')) ? path.join(folder, `${session}.json`) : '');
  const load = session => { try { const kept = JSON.parse(fs.readFileSync(file(session), 'utf8')); return kept?.version === 1 ? kept : null; } catch { return null; } };
  const held = new Map();   // what this app last wrote: the disk can be behind while Windows holds the file (lib/private-file.js)
  const draftsOf = session => held.get(session) || new Map(load(session)?.drafts || []);
  const of = session => Object.fromEntries(draftsOf(session));
  const forget = session => { held.delete(session); if (file(session)) dropPrivate(file(session)); };
  function put(session, question, value, was) {
    if (!file(session) || !question || String(value ?? '').length > MAX_VALUE) return false;
    const drafts = new Map(draftsOf(session));
    if (value === null && (!drafts.has(question) || (was !== undefined && drafts.get(question).trim() !== was.trim()))) return true;
    drafts.delete(question);
    if (value !== null) drafts.set(question, String(value));
    if (!drafts.size) { forget(session); return true; }
    const kept = new Map([...drafts].slice(-MAX_DRAFTS));
    fs.mkdirSync(folder, {recursive: true, mode: 0o700});
    writePrivate(file(session), JSON.stringify({version: 1, session, at: now(), drafts: [...kept]}));
    held.set(session, kept);
    return true;
  }
  /** Drops every record not written to for `keepMs` whose form is not kept either (`held`), or unreadable. */
  function sweep(keepMs, held = () => false) {
    let names = [];
    try { names = fs.readdirSync(folder).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)); } catch { /* nothing kept yet */ }
    for (const session of names) { const kept = load(session); if (!kept || (!held(session) && now() - kept.at >= keepMs)) forget(session); }
  }
  return {of, put, forget, sweep};
}
