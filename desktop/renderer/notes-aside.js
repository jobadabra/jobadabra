// The Profile's "Notes from Notion" block (a move's leftovers from every Notion page): kept in the saved Profile, left out of what the AI reads or our servers get.
// Why (2 Jan 2027): read as the Profile, a recruiter's salary figure or an interview remark could answer a form. Nothing here removes it. It usually sits last, so whatever
// adds at the end of the page goes above it (a line inside it is never read). The engine's side: src/profile_notes.py. Guard: test/unit/main/notes-aside.test.js.
export const NOTES_TITLE = 'Notes from Notion';   // about Notion: the heading a move writes into the saved page, matched as stored

/** -> [first, after last] of the block's lines in `lines` (Markdown), or null: from its heading to the next of the same or a higher level. */
export function notesSpan(lines) {
  const from = lines.findIndex(line => /^##\s+(.*?)\s*$/.exec(line)?.[1] === NOTES_TITLE);
  if (from < 0) return null;
  const next = lines.findIndex((line, n) => n > from && /^#{1,2}\s/.test(line));
  return [from, next < 0 ? lines.length : next];
}

/** -> `page` without the block: the Markdown, or the entries of an outline or of blocks. */
export function withoutMoveNotes(page) {
  if (Array.isArray(page)) {
    let inside = false;
    return page.filter(entry => {
      const level = /^heading_(\d)$/.exec(entry.type || '')?.[1];
      if (level && level <= 2) inside = level === '2' && String(entry.text).trim() === NOTES_TITLE;
      return !inside;
    });
  }
  const lines = String(page ?? '').split('\n'), span = notesSpan(lines);
  return span ? [...lines.slice(0, span[0]), ...lines.slice(span[1])].join('\n') : page;
}

/**
 * The saved Markdown as {own, join}: `own` is the page without the block; join(next) is `next` (own, edited) with the block put back unchanged, before
 * the section that followed it, else at the end. A block that `next` carries itself is dropped: the saved one wins. No block: both pass through.
 */
export function splitNotes(saved) {
  const text = String(saved ?? ''), lines = text.split('\n'), span = notesSpan(lines);
  if (!span) return {own: text, join: next => next};
  const block = lines.slice(...span), after = lines.slice(span[1]);
  return {own: [...lines.slice(0, span[0]), ...after].join('\n'), join: next => {
    const rest = withoutMoveNotes(String(next)).split('\n'), at = after.length ? rest.lastIndexOf(after[0]) : -1;
    if (at >= 0) return [...rest.slice(0, at), ...block, ...rest.slice(at)].join('\n');
    const head = rest.join('\n').replace(/\s+$/, '');
    return `${head}${head ? '\n\n' : ''}${block.join('\n')}`;
  }};
}
