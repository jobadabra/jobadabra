// What the person picked or typed in a session's drawer and nothing has taken yet, one file per session, so it shows again after a switch, a page change or a restart (A112).
// A draft of that application only: it becomes a saved answer only by Continue, as before. Beside the kept form (lib/kept-forms.js, which drops both together). Guard: test/unit/main/kept-drafts.test.js.
import fs from 'node:fs';
import path from 'node:path';
import {writePrivate} from './private-file.js';

const MAX_DRAFTS = 200, MAX_VALUE = 20_000, SESSION = /^[\w-]{1,64}$/;

/** The drafts in `folder`: of(session) -> {question: value}; put(session, question, value|null) -> whether it is on disk ('' is a cleared answer, null takes the draft back); forget; sweep. */
export function createKeptDrafts(folder, {now = Date.now} = {}) {
  const file = session => (folder && SESSION.test(String(session || '')) ? path.join(folder, `${session}.json`) : '');
  const load = session => { try { const kept = JSON.parse(fs.readFileSync(file(session), 'utf8')); return kept?.version === 1 ? kept : null; } catch { return null; } };
  const of = session => Object.fromEntries(load(session)?.drafts || []);
  const forget = session => { if (file(session)) fs.rmSync(file(session), {force: true}); };
  function put(session, question, value) {
    if (!file(session) || !question) return false;
    const drafts = new Map(load(session)?.drafts || []);
    drafts.delete(question);
    if (value !== null) drafts.set(question, String(value).slice(0, MAX_VALUE));
    fs.mkdirSync(folder, {recursive: true, mode: 0o700});
    writePrivate(file(session), JSON.stringify({version: 1, session, at: now(), drafts: [...drafts].slice(-MAX_DRAFTS)}));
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
