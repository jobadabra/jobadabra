// The Profile's "Notes from Notion" block (a move's leftovers from every Notion page): kept in the saved Profile, left out of what the AI reads or our servers get.
// Why (2 Jan 2027): read as the Profile, a recruiter's salary figure or an interview remark could answer a form. Nothing here removes it. It usually sits last, so whatever
// adds at the end of the page goes above it (a line inside it is never read). The engine's side: src/profile_notes.py. Guard: test/unit/main/notes-aside.test.js.
export const NOTES_TITLE = 'Notes from Notion';   // about Notion: the heading a move writes into the saved page, matched as stored

/**
 * -> [[first, after last], …]: the blocks' lines in `lines` (Markdown), each from its heading to the next of the same or a higher level that is not a
 * block's own. There can be more than one (a second move from a page that already had the heading); ones side by side count as one.
 */
export function notesSpans(lines) {
  const spans = [];
  let from = -1;
  lines.forEach((line, n) => {
    if (!/^#{1,2}\s/.test(line)) return;
    const notes = /^##\s+(.*?)\s*$/.exec(line)?.[1] === NOTES_TITLE;
    if (notes && from < 0) from = n;
    else if (!notes && from >= 0) { spans.push([from, n]); from = -1; }
  });
  if (from >= 0) spans.push([from, lines.length]);
  return spans;
}

const outside = (lines, spans) => lines.filter((_, n) => !spans.some(([from, to]) => n >= from && n < to));

/** -> `page` without the blocks: the Markdown, or the entries of an outline or of blocks. */
export function withoutMoveNotes(page) {
  if (Array.isArray(page)) {
    let inside = false;
    return page.filter(entry => {
      const level = /^heading_(\d)$/.exec(entry.type || '')?.[1];
      if (level && level <= 2) inside = level === '2' && String(entry.text).trim() === NOTES_TITLE;
      return !inside;
    });
  }
  const lines = String(page ?? '').split('\n'), spans = notesSpans(lines);
  return spans.length ? outside(lines, spans).join('\n') : page;
}

/**
 * The saved Markdown as {own, join}: `own` is the page without the blocks; join(next) is `next` (own, edited) with each block put back unchanged, before
 * the section that followed it, else at the end. A block that `next` carries itself is dropped: the saved ones win. No block: both pass through.
 */
export function splitNotes(saved) {
  const text = String(saved ?? ''), lines = text.split('\n'), spans = notesSpans(lines);
  if (!spans.length) return {own: text, join: next => next};
  return {own: outside(lines, spans).join('\n'), join: next => {
    let rest = withoutMoveNotes(String(next)).split('\n'), before = rest.length;
    const atEnd = [];
    for (const [from, to] of [...spans].reverse()) {   // last first: each is looked for above the one already put back
      const block = lines.slice(from, to), at = to < lines.length ? rest.lastIndexOf(lines[to], before - 1) : -1;
      if (at < 0) atEnd.unshift(block);
      else { rest = [...rest.slice(0, at), ...block, ...rest.slice(at)]; before = at; }
    }
    return atEnd.reduce((page, block) => {
      const above = page.replace(/\s+$/, '');
      return `${above}${above ? '\n\n' : ''}${block.join('\n')}`;
    }, rest.join('\n'));
  }};
}
