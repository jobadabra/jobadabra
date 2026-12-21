// What the person typed or picked in the drawers of closed forms, for the rows of Needs you: a row says Continue once its last question is answered, as its drawer does (A140, owner, 22 Dec 2026).
// The drafts themselves are kept by main (lib/kept-drafts.js); this holds what the window knows of them, never sends and never saves one.
import {pageGone} from '../application-state.js';

const seen = new Map();   // session id -> {question: value}
/** The drafts known of the session `id`: {question: value}. */
export const draftsOf = id => seen.get(id) || {};
/** Notes one draft of the session `id`; null takes it back. */
export function noteDraft(id, question, value) {
  const next = {...draftsOf(id), [question]: value};
  if (value === null) delete next[question];
  seen.set(id, next);
}
/** Reads the drafts of the closed forms of `list` not read yet; `isClosed(item)`: its page was found gone; `changed` runs once when any had one. What was typed meanwhile wins. */
export async function askDrafts(list, isClosed, changed) {
  const due = list.filter(item => !seen.has(item.id) && pageGone(item, isClosed(item)));
  for (const item of due) seen.set(item.id, {});
  const found = await Promise.all(due.map(async item => {
    const {drafts} = await Promise.resolve(window.pilot.sessionDrafts?.(item.id)).catch(() => null) || {};
    if (!drafts || !Object.keys(drafts).length) return false;
    seen.set(item.id, {...drafts, ...draftsOf(item.id)});
    return true;
  }));
  if (found.some(Boolean)) changed();
}
