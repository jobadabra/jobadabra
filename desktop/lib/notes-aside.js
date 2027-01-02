// The Profile's "Notes from Notion" block (a move's leftovers from every Notion page): kept on the page for the person, left out of what the AI reads or our servers get.
// Why (2 Jan 2027): read as the Profile, a recruiter's salary figure or an interview remark could answer a form. Only reading leaves it out; nothing is removed or rewritten.
// The engine's side: src/profile_notes.py. Guard: test/unit/main/notes-aside.test.js.
const TITLE = 'Notes from Notion';

/** -> `page` without the block, from its heading to the next of the same or a higher level: the Markdown, or the entries of an outline or of blocks. */
export function withoutMoveNotes(page) {
  let inside = false;
  const keep = (level, title) => {
    if (level && level <= 2) inside = level === 2 && String(title).trim() === TITLE;
    return !inside;
  };
  if (Array.isArray(page)) return page.filter(entry => keep(/^heading_/.test(entry.type || '') ? Number(entry.type.slice(-1)) : 0, entry.text));
  if (!String(page ?? '').includes(TITLE)) return page;
  return page.split('\n').filter(line => { const heading = /^(#{1,2})\s+(.*)/.exec(line); return keep(heading?.[1].length, heading?.[2]); }).join('\n');
}
