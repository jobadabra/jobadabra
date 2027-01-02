// A Markdown text (profile.md, answers.md, knowledge.md) read and edited as a page of blocks, the same shape the Notion
// adapter gives (lib/store/notion.js): headings, list items, paragraphs and tables, each with an id. Pure functions over the text;
// lib/store/sqlite.js reads and writes the file. Guarded by desktop/test/unit/main/store-contract.test.js.
//
// Ids are line numbers (`L<n>`) of the text the block was read from. An edit names the block it read; if that line no longer
// holds the same text (the file changed in between), the edit throws instead of touching the wrong line.

const HEADING = /^(#{1,3})\s+(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const ROW = /^\s*\|(.*)\|\s*$/;
const RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

// Why (2 Jan 2027, Windows CI): there the engine ends each line with \r\n (src/stores/sqlite.py Texts.set), and `.` does not match \r: no heading and no list item was seen, so a moved Profile had no facts at all.
const linesOf = text => String(text || '').split(/\r?\n/);

// Why (2 Jan 2027, the first moved account): text moved from Notion is stored by src/stores/notion_blocks.py, which puts a backslash before its special characters
// ("English: C1 \[language\]") and folds an address Notion linked ("[a@b.c](mailto:a@b.c)"). Read raw, no kind mark was seen: the work-eligibility table was
// empty and "\[duration\]" was part of an answer. Every reader gets the words as Notion shows them; bold stays, as its readers expect it.
const ESCAPED = /\\([\\*`[\]#>|+.)▸-])/g;
const LINK = /\\.|\[((?:\\.|[^[\]\\])*)\]\(([^)\s]*)\)/g;   // an escaped bracket first: it opens no link
const address = text => text.replace(/^(?:mailto:|tel:|https?:\/\/)/i, '').replace(/\/$/, '').toLowerCase();
const unescaped = text => text.replace(ESCAPED, '$1');
/** A stored line's words: a linked address is the address, a link with a name stays as written. */
export const asWords = text => unescaped(String(text).replace(LINK, (link, name, url) => (name !== undefined && address(unescaped(name)) === address(url) ? name : link)));
/** A whole stored text with its words as Notion showed them, its headings, lists and tables kept: what the AI reads. */
export const textAsWords = text => linesOf(text).map(asWords).join('\n');
// Bold or code around a label or value is formatting, never part of a fact (a moved Profile keeps it as Markdown).
export const formatless = text => String(text || '').replace(/\*\*|`/g, '');
// What the person or the app writes, stored so that it reads back as typed. Ordinary text, a mark included, needs no backslash; bold and code are formatting, as on Notion (notion-write.js).
const stored = text => text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((piece, at) => (at % 2 || asWords(piece) === piece ? piece : piece.replace(/[\\*`[\]]/g, '\\$&'))).join('');

// A cell's own pipe is written `\|` (setCell): split only on the others, and read it back as `|` (#340).
const rawCellsOf = line => line.match(ROW)[1].split(/(?<!\\)\|/).map(cell => cell.trim());
const cellsOf = line => rawCellsOf(line).map(asWords);
const id = n => `L${n}`;
const lineOf = blockId => Number(String(blockId).replace(/^[LT]/, ''));

// One line → a block, or null (blank). Table lines are gathered by outline().
function block(line, n) {
  const heading = line.match(HEADING);
  if (heading) return {id: id(n), type: `heading_${heading[1].length}`, text: asWords(heading[2].trim())};
  const bullet = line.match(BULLET);
  if (bullet) return {id: id(n), type: 'bulleted_list_item', text: asWords(bullet[1].trim())};
  const numbered = line.match(NUMBERED);
  if (numbered) return {id: id(n), type: 'numbered_list_item', text: asWords(numbered[1].trim())};
  return line.trim() ? {id: id(n), type: 'paragraph', text: asWords(line.trim())} : null;
}

// The page in order: text blocks, and tables as {type: 'table', header, rows: [{id, cells}]} (the header row included, flagged).
export function outline(text) {
  const lines = linesOf(text), items = [];
  for (let n = 0; n < lines.length; n++) {
    if (ROW.test(lines[n]) && !RULE.test(lines[n])) {
      const table = {id: `T${n}`, type: 'table', header: RULE.test(lines[n + 1] || ''), rows: []};
      while (n < lines.length && ROW.test(lines[n])) {
        if (!RULE.test(lines[n])) table.rows.push({id: id(n), type: 'table_row', cells: cellsOf(lines[n])});
        n++;
      }
      n--;
      items.push(table);
    } else {
      const each = block(lines[n], n);
      if (each) items.push(each);
    }
  }
  return items;
}

// Every block with text, in order (table rows are not text blocks, as in Notion).
export const blocks = text => outline(text).filter(item => item.type !== 'table');

// Readable text as the AI prompts use it: table rows as "a | b" (Notion: lib/notion-read.js pageText).
export const readable = text => outline(text).flatMap(item => (item.type === 'table' ? item.rows.map(row => row.cells.join(' | ')) : [item.text]))
  .filter(Boolean).join('\n');

function at(lines, blockId, expect) {
  const n = lineOf(blockId);
  if (!(n >= 0 && n < lines.length) || (expect !== undefined && !(block(lines[n], n)?.text ?? '').includes(expect))) {
    throw new Error('This page changed since it was read; open it again');
  }
  return n;
}
const one = line => String(line).replace(/\s*\n\s*/g, ' ').trim();
const bullet = line => `- ${stored(one(line))}`;
const prefixOf = line => (line.match(HEADING) ? `${line.match(HEADING)[1]} ` : (line.match(/^(\s*([-*+]|\d+[.)])\s+)/) || ['', ''])[1]);

// A paragraph's text that would read as a list, a heading or a table row gets a backslash, as the move writes it (notion_blocks.py _guard).
const asParagraph = line => (NUMBERED.test(line) ? line.replace(/^(\d+)/, '$1\\') : HEADING.test(line) || BULLET.test(line) || ROW.test(line) ? `\\${line}` : line);

export function setText(text, item, value) {
  const lines = linesOf(text), n = at(lines, item.id, item.text);
  const prefix = prefixOf(lines[n]), words = stored(one(value));
  lines[n] = prefix + (prefix ? words : asParagraph(words));
  return lines.join('\n');
}

export function remove(text, item) {
  const lines = linesOf(text);
  lines.splice(at(lines, item.id, item.text), 1);
  return lines.join('\n');
}

export function append(text, values) {
  const body = String(text || '').replace(/\s+$/, '');
  return (body ? `${body}\n` : '') + values.map(bullet).join('\n') + '\n';
}

// After a table (its id `T<n>`): after its last row, never inside it.
export function insertAfter(text, blockId, values) {
  const lines = linesOf(text);
  let n = at(lines, blockId);
  if (String(blockId).startsWith('T')) while (n + 1 < lines.length && ROW.test(lines[n + 1])) n++;
  lines.splice(n + 1, 0, ...values.map(bullet));
  return lines.join('\n');
}

// A "## heading" at the end; returns [text, its id].
export function appendHeading(text, value) {
  const body = String(text || '').replace(/\s+$/, '');
  const lines = (body ? `${body}\n\n## ${one(value)}` : `## ${one(value)}`).split('\n');
  return [lines.join('\n') + '\n', id(lines.length - 1)];
}

// One cell of a table row, the others kept.
export function setCell(text, row, index, value) {
  const lines = linesOf(text), n = at(lines, row.id);
  const cells = rawCellsOf(lines[n]);   // still escaped: written back as they were
  cells[index] = stored(one(value)).replace(/\|/g, '\\|');
  lines[n] = `| ${cells.join(' | ')} |`;
  return lines.join('\n');
}
