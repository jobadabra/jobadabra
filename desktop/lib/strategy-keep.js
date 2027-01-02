// A rebuilt strategy never costs the person what they saved. Why (20 Dec 2026): accepting a new draft wrote it over the whole Profile and answers pages, so saved answers, the phone number and work eligibility were
// lost. The saved pages are read first and the draft goes around them, by the same code on every store: an answers page is only added to (an open ❓ filled, a question it does not hold added, each "(new)" until the
// person saves it); a Profile keeps its contact details, Your details sections and form answers as they are, and the rest of it is the draft's, which is what Rebuild is for. A page that cannot be read stops the
// save before anything is written. The first setup does not come here. Guarded by desktop/test/unit/main/strategy-keep.test.js.
import fs from 'node:fs';
import {changeFor, lineFor, sections as answerSections, withState} from '../renderer/answers-model.js';
import * as contactDetails from './contact.js';
import * as notionGate from './notion-gate.js';
import {NOTES_TITLE} from '../renderer/notes-aside.js';
import {SECTIONS} from './profile-sections.js';
import {key} from './questions.js';
import {outline as outlineOf} from './store/markdown-page.js';
import {openStore} from './store/index.js';
import * as sqliteStore from './store/sqlite.js';
import {FORM_ONLY} from './strategy-rebuild.js';
import {applyEdits} from './text-outline-handlers.js';

const bare = title => String(title || '').replace(/^[^\p{L}\p{N}]+/u, '').trim().toLowerCase();
const DETAILS = new Set(Object.values(SECTIONS).map(bare));
const isNotes = title => String(title).trim() === NOTES_TITLE;   // a move's notes: a rebuild never drops them (renderer/notes-aside.js)
const isKept = title => FORM_ONLY.test(title) || DETAILS.has(bare(title)) || isNotes(title);
const isContact = title => bare(title) === bare(contactDetails.HEADING);

// The texts' store: Notion when it is connected, else this Mac's files (also while no store is chosen yet). cache: false = the page as it is now, not a copy kept from a minute ago.
const onServers = storage => storage.settings().store === 'server';
const pages = (storage, fetcher) => (notionGate.notionInUse(storage) || onServers(storage) ? openStore(storage, {fetcher, cache: false}) : sqliteStore.open(storage));

/** The saved pages as outlines: {profile, answers}. Throws (`unreadable: true`) when one cannot be read. */
export async function savedPages(storage, {fetcher} = {}) {
  try {
    // storage.readText answers '' for a file it cannot read, which here would pass for an empty page.
    if (!notionGate.notionInUse(storage) && !onServers(storage)) for (const name of [sqliteStore.FILES.profile, sqliteStore.FILES.answers]) if (fs.existsSync(storage.path(name))) fs.readFileSync(storage.path(name), 'utf8');
    const store = pages(storage, fetcher);
    return {profile: await store.page('profile').outline(), answers: await store.page('answers').outline()};
  } catch (error) { throw Object.assign(new Error(error.message), {unreadable: true}); }
}

/** An outline as Markdown (a nested list as plain bullets). */
export function markdownOf(items) {
  const row = cells => `| ${cells.map(cell => cell.replace(/\|/g, '\\|').replace(/\n/g, ' ')).join(' | ')} |`;
  const of = item => {
    if (item.type === 'table') return (item.rows || []).flatMap((each, n) => (n === 0 && item.header ? [row(each.cells), row(each.cells.map(() => '---'))] : [row(each.cells)]));
    const level = /^heading_(\d)$/.exec(item.type)?.[1], text = String(item.text || '');
    const line = !text.trim() ? [] : [level ? `${'#'.repeat(Number(level))} ${text}` : item.type === 'bulleted_list_item' ? `- ${text}` : item.type === 'numbered_list_item' ? `1. ${text}` : text];
    return [...(level ? ['', ...line] : line), ...(item.children || []).map(child => ({...child, ...(child.type === 'paragraph' ? {type: 'bulleted_list_item'} : {})})).flatMap(of)];
  };
  return (items || []).flatMap(of).join('\n').trim();
}

// One draft answer against the saved page -> {edit} for an open ❓ it answers, {line} for a question the page does not hold, {} for one the person answered.
function placed(item, there, prose) {
  const value = withState(item.value, 'new');   // the draft's words, not the person's
  if (there?.open) return {edit: changeFor(there, value)};
  return there || prose ? {} : {line: item.kind === 'note' ? value : lineFor(item.question, value)};
}

// Where a section's new lines go: after the saved section's last line, else a section of their own.
const linesEdit = (home, title, lines) => (home ? {op: 'insert', after: home.after, lines} : title ? {op: 'section', heading: title, lines} : {op: 'append', lines});

/**
 * The edits (text-outline-handlers.js applyEdits) that bring a draft's answers to the saved page: an open ❓ the draft answers, and the questions the page does not hold. A question with a saved value is never
 * touched, whatever the draft says, and a section the person wrote as plain sentences (a letter style) gets no lines beside them. Every value is marked "(new)": the draft's words, not the person's.
 */
export function answerEdits(saved, draftText) {
  const page = answerSections(saved), edits = [], seen = new Set();
  const held = new Map(page.flatMap(section => section.items.filter(item => item.question).map(item => [key(item.question), item])));
  const isNew = item => item.kind === 'note' || (!seen.has(key(item.question)) && !!seen.add(key(item.question)));   // the draft's first answer to a question counts
  for (const section of answerSections(outlineOf(draftText))) {
    const home = page.find(each => bare(each.title) === bare(section.title)), prose = !!home?.items.every(item => item.kind === 'note');
    const found = section.items.filter(item => item.value && isNew(item))   // the draft's own ❓ answers nothing
      .map(item => (item.kind === 'note' ? placed(item, null, !!home) : placed(item, held.get(key(item.question)), prose)));
    const lines = found.map(each => each.line).filter(Boolean);
    edits.push(...found.map(each => each.edit).filter(Boolean), ...(lines.length ? [linesEdit(home, section.title, lines)] : []));
  }
  return edits;
}

// A Profile cut at its headings: [{title, level, text}], the lines before the first heading with no title. A deeper heading belongs to the kept section above it.
function cut(markdown) {
  const out = [{title: '', level: 9, lines: []}];
  for (const line of String(markdown || '').split('\n')) {
    const heading = line.match(/^\s*(#+)\s+(.*)/), last = out.at(-1);
    if (heading && !(isKept(last.title) && heading[1].length > last.level && (isNotes(last.title) || !isKept(heading[2])))) out.push({title: heading[2].trim(), level: heading[1].length, lines: [line]});
    else last.lines.push(line);
  }
  return out.map(each => ({...each, text: each.lines.join('\n').trim()})).filter(each => each.text);
}

// A contact line -> {id, value}: which detail it is and what it holds ('' for an unset ❓); {} for any other line.
const CONTACT_IDS = new Map(Object.entries(contactDetails.LABELS).map(([id, label]) => [label.toLowerCase(), id]).concat([['name', 'full_name']]));
function contactRow(line) {
  const [label, ...rest] = line.replace(/\*\*/g, '').replace(/^\s*[-*]\s+/, '').split(':'), value = rest.join(':').trim();
  const id = CONTACT_IDS.get(label.trim().toLowerCase());
  return id ? {id, value: value.startsWith('❓') ? '' : value} : {};
}

/** The draft's Profile with the sections the person's saved facts live in taken from the saved page. The draft's contact only fills what is empty there. */
export function profileWith(saved, draftText, contact = {}) {
  const kept = cut(markdownOf(saved)).filter(each => isKept(each.title)), titles = new Set(kept.map(each => bare(each.title)));
  const known = {};
  for (const line of kept.filter(section => !DETAILS.has(bare(section.title)) && !isNotes(section.title)).flatMap(each => each.text.split('\n'))) {
    const {id, value} = contactRow(line);
    if (id && value) known[id] ??= value;
  }
  const named = known.full_name || known.first_name || known.last_name;   // a name the person wrote is whole: the CV's other spelling is not put beside it
  const fresh = Object.fromEntries(Object.entries(contact || {}).filter(([id, value]) => value && contactDetails.LABELS[id] && !known[id] && !(named && /_name$/.test(id))));
  const own = kept.find(each => isContact(each.title));
  if (own) own.text = own.text.split('\n').filter(line => { const {id, value} = contactRow(line); return !id || value || !fresh[id]; }).join('\n');   // an unset "Phone: ❓" makes room: a reader takes the first row of a label
  if (own && Object.keys(fresh).length) own.text += `\n${contactDetails.markdown(fresh).split('\n').slice(1).join('\n')}`;
  return [...cut(draftText).filter(each => !titles.has(bare(each.title))), ...kept.filter(each => !isNotes(each.title)), ...(own || !Object.keys({...fresh, ...known}).length ? [] : [{text: contactDetails.markdown({...fresh, ...known})}]), ...kept.filter(each => isNotes(each.title))]
    .map(each => each.text).join('\n\n') + '\n';
}

/** What accepting `draft` writes when a strategy was there before: {profile: the Profile's Markdown, edits: the answers page's, saved}. Reads only. */
export async function keepSaved(storage, draft, options) {
  const saved = await savedPages(storage, options);
  return {saved, profile: profileWith(saved.profile, draft.profile_markdown, draft.contact), edits: answerEdits(saved.answers, draft.answers_markdown)};
}

/** Adds the draft's answers to the saved page. A line the person changed since it was read stays theirs. -> {saved, missing} counts. */
export async function addAnswers(storage, {saved, edits}, {fetcher} = {}) {
  const done = await applyEdits(pages(storage, fetcher).page('answers'), saved.answers, edits);
  return {saved: done.saved, missing: done.missing.length};
}

/** Both pages before and after, as Markdown, for the review (strategy-rebuild.js rebuildGroups). */
export async function preview({saved, profile}, draft) {
  let text = markdownOf(saved.answers);
  const before = {profile: markdownOf(saved.profile), answers: text};
  const page = sqliteStore.open({readText: () => text, writeText: (_, next) => { text = next; }}).page('answers'), items = await page.outline();
  await applyEdits(page, items, answerEdits(items, draft.answers_markdown));
  return {before, after: {profile_markdown: profile, answers_markdown: text}};
}
