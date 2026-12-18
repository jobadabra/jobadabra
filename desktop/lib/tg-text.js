// The words of one item line in a Telegram message (and its e-mail form): a job title cut at a separator, never mid-word; a company as a person reads it; a list of places as its first and a count.
// The JavaScript twin of src/tgcard.py's short_title, company and places; the same rules, the same cases (test/unit/main/tg-text.test.js, tests/unit/test_tgcard.py). Pure: no I/O.
// Why (owner, 19 Dec 2026, via coordinator 27: every Telegram message "reads clean and scans in 2-3 seconds"): the chat export showed "Member of Technical Staff, GPU…", "nebius" and six-city lists.

export const TITLE_MAX = 48;
const SEPARATOR = /\s+[-–—|·]\s+|,\s+|\s+\(/;   // where a title's tail (team, place, level) starts

/** A title for one line: whole when it fits; else its tail dropped at the last separator that makes it fit; else cut at a word with "…". */
export function shortTitle(title = '', most = TITLE_MAX) {
  const text = String(title ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= most) return text;
  const pieces = text.split(new RegExp(`(?=${SEPARATOR.source})`));
  for (let keep = pieces.length - 1; keep > 0; keep -= 1) {
    const head = pieces.slice(0, keep).join('').trim();
    if (head.length <= most && head.length >= 8) return head;
  }
  const cut = text.slice(0, most - 1), space = cut.lastIndexOf(' ');
  return `${(space > most / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:(\-–—|·]+$/, '')}…`;
}

const MACHINE = /^[\w.-]*[._][\w.-]*\d[\w.-]*$|^[\w-]+(\.[\w-]+){2,}$/;   // one token of dots, underscores and digits ("fa-errt-prod1.ocs.CX_1"): a system's id, not a name
/** A company as a person reads it: a lower-case board slug ("nebius") gets its capital; a system's id is no name (''). Names with their own capitals stay as written. */
export function companyName(name = '') {
  const text = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!text || (!text.includes(' ') && MACHINE.test(text))) return '';
  return text === text.toLowerCase() && /^\p{Ll}/u.test(text) ? text[0].toUpperCase() + text.slice(1) : text;
}

/** "Amsterdam, Netherlands; Berlin, Germany; Remote" -> "Amsterdam +2": the first place's city and how many more. One place stays whole. */
export function placesLine(text = '') {
  const all = [...new Set(String(text ?? '').split(/\s*;\s*/).map(one => one.trim()).filter(Boolean))];
  if (all.length < 2) return all[0] || '';
  return `${all[0].split(',')[0].trim()} +${all.length - 1}`;
}
