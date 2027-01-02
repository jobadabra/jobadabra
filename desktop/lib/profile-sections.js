// Your details' sections beyond Contact (owner, 17 Oct 2026: "Your details = facts, in 3 sections"): Work eligibility, Availability & compensation and
// Languages. Each is a heading on the Profile page with "Label: value" lines under it, the shape of 📇 Contact details (lib/contact.js), on every store
// (lib/store): the Profile stays one page, so a value moved here never leaves it. Forms and Strategy read these facts from here: one source per value.
// Guarded by test/unit/main/profile-sections.test.js.
import {t} from '../i18n/detail-notices.js';
import {answerSaved} from './saved-answers.js';
import {openStore} from './store/index.js';
import {splitMark, withMark} from '../renderer/question-kind.js';
import {writeRights} from './work-rights.js';

export const SECTIONS = {
  eligibility: '🛂 Work eligibility',
  availability: '💶 Availability & compensation',
  languages: '🗣️ Languages',
  declarations: '🙋 Office days & declarations',
};

const profile = (storage, fetcher) => openStore(storage, {fetcher}).page('profile');
const isHeading = block => block.type.startsWith('heading');
// Our headings are written by the app: matched whole, the leading emoji aside (a person may delete or change it).
const bare = text => String(text || '').replace(/^[^\p{L}\p{N}]+/u, '').trim().toLowerCase();
const keyOfHeading = text => Object.keys(SECTIONS).find(key => bare(SECTIONS[key]) === bare(text)) || '';

// The page's blocks grouped: {[key]: {heading, lines}} for each section found.
function grouped(blocks) {
  const out = {};
  let current = null;
  for (const block of blocks) {
    if (isHeading(block)) {
      const key = keyOfHeading(block.text);
      current = key && !out[key] ? (out[key] = {heading: block, lines: []}) : null;
    } else if (current) current.lines.push(block);
  }
  return out;
}

// "Notice period: 1 month [duration]" -> {label, value, kind}: a line's kind is the mark at its end (renderer/question-kind.js), the same text on every store.
// A note rides before the mark: "Target: 10000 CHF/month net (note: a target, not a posted field) [salary]". The words the value does not hold stay in the note.
const NOTE = /^(.*?)\s*\(note: (.*)\)\s*$/s;
// Bold or code around a label or value is formatting, never part of a fact (a moved Profile keeps it as Markdown).
export const formatless = text => String(text || '').replace(/\*\*|`/g, '');
// Why (2 Jan 2027): a mark that was not recognised got a second one behind it ("C1 [language] [language]"); all of them go, the last says the kind.
function marksOff(line) {
  const marked = splitMark(line);
  for (let inner = splitMark(marked.text); inner.marked; inner = splitMark(inner.text)) marked.text = inner.text;
  return marked;
}
export const parseLine = line => {
  const marked = marksOff(formatless(line)), text = marked.text, at = text.indexOf(':');
  const item = at < 0 ? {label: text.trim(), value: ''} : {label: text.slice(0, at).trim(), value: text.slice(at + 1).replace(/^[\s:]+/, '').trim()};   // "Q: : A": the label's own colon
  const noted = item.value.match(NOTE);
  if (noted) { item.value = noted[1].trim(); item.note = noted[2].trim(); }
  return marked.marked ? {...item, kind: marked.kind} : item;
};

// -> {eligibility: [{label, value}], availability: [...], languages: [...]} (an empty section or a missing one: []).
export async function read(storage, fetcher) {
  const found = grouped(await profile(storage, fetcher).blocks());
  return Object.fromEntries(Object.keys(SECTIONS).map(key => [key, (found[key]?.lines || []).map(line => parseLine(line.text)).filter(item => item.label)]));
}

/** The text an item is written as. */
export const lineFor = item => withMark(`${String(item.label).replace(/[\s:]+$/, '').trim()}: ${String(item.value).trim()}${String(item.note || '').trim() ? ` (note: ${String(item.note).trim()})` : ''}`, {kind: item.kind || 'text'});

const words = text => String(text || '').replace(/\*\*|`/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const LIMIT = 1900;   // a Notion bullet is cut there (lib/notion-read.js)
/** Whether a {label, value} written as a line reads back as itself, with no word cut or taken for a mark or a note. */
export function holds(item) {
  const line = lineFor(item), back = parseLine(line);
  return line.length <= LIMIT && words(back.value) === words(item.value) && words(back.label) === words(String(item.label).replace(/[\s:]+$/, ''));
}
const labelKey = label => words(String(label || '').replace(/[\s:]+$/, ''));

// The section's facts replaced by these items ({label, value, kind?}); its heading is added at the end of the page the first time.
// The new lines go in first and are read back, and only then do the old ones go: cut off or refused anywhere, nothing is lost (2 Jan 2027: a move's pause between
// a removal and the insert would have dropped the section). Lines that read back otherwise are taken out again, so
// none is doubled. A line with no "label: value" that no item rewrites is a person's own and stays.
export async function save(storage, key, items, fetcher) {
  if (!SECTIONS[key]) throw new Error(`"${key}" is not a Your details section`);
  const page = profile(storage, fetcher);
  const section = async () => grouped(await page.blocks())[key];
  const found = await section();
  const lines = (items || []).filter(item => item?.label && String(item.value ?? '').trim()).map(lineFor);
  const named = new Set((items || []).filter(item => item?.label && String(item.value ?? '').trim()).map(item => labelKey(item.label)));
  // Why (#3850, owner 12 Nov 2026): a written section is a saved answer, which compares the stored form checks again (lib/saved-answers.js, 13 Dec 2026); Work eligibility, where work rights live, also refreshes the engine's copy (lib/work-rights.js).
  const written = () => { if (key === 'eligibility') writeRights(storage, lines.map(parseLine)); answerSaved(storage); return lines; };
  let old = found?.lines || [];
  if (lines.length) {
    const heading = found?.heading.id || await page.appendHeading(SECTIONS[key]);
    await page.insertAfter(heading, lines);
    // What arrived lies under the heading, above the old lines: only as many as the section gained, so an old one never goes. A tidy-up that fails too leaves both.
    const takeOut = async now => { for (const line of now.slice(0, Math.max(0, now.length - old.length)).reverse()) await page.remove(line).catch(() => {}); };
    const reread = async () => (await section())?.lines || [];
    let now;   // read again: on this computer and our servers a line's id is its number, which the insert moved
    try { now = await reread(); } catch (error) {
      await reread().then(takeOut, () => {});   // asked once more: a dropped connection is often back at once
      throw error;
    }
    const back = (line, at) => [line, line.slice(0, LIMIT)].some(written => words(now[at]?.text) === words(written));   // whole, or cut as Notion cuts it
    if (!lines.every(back)) {
      await takeOut(now);
      throw Object.assign(new Error(t('detailNotice.saveFailed')), {notInPlace: true});
    }
    old = now.slice(lines.length);
  }
  const replaced = line => { const item = parseLine(line.text); return !!item.label && (!!item.value || named.has(labelKey(item.label))); };
  for (const line of old.filter(replaced).reverse()) await page.remove(line);   // last first: line numbers above stay
  return written();
}
