// Your details read first (owner's review, 18 Oct 2026, item 5: "a readable profile, not an expanded questionnaire"; UI redesign A): Contact, Professional links,
// Work eligibility, Availability & compensation and Languages each show a compact summary drawn from their editor's own boxes (so drafts, CV proposals and
// saving stay exactly as they were), a quiet Edit opens the editor in place, and Done leaves an editor with no change; with changes the Profile page's one
// bar decides, and Save all / Discard all close the editors. Contact and Links read as columns (mockup 05: icon · small grey label · value); the fact cards as a calm two-column summary (renderer/fact-summary.js). Guarded by test/unit/renderer/details-read.test.js.
import '../../i18n/screens-pages.js';
import '../../i18n/screens.js';
import {t} from '../../i18n/index.js';
import {CARD_EDIT, el} from '../components.js';
import {chipLine, doneButton, factColumns, isEditing, setEditing} from '../card-shell.js';
import {checkBadge, checkCount, eligibilityView, languagesView, summaryView} from '../fact-summary.js';
import {icon} from '../icons.js';
import {factOf} from '../fact-line.js';
import {splitPermit} from '../question-values.js';
import {eligibilityOf, isAsked} from '../work-eligibility.js';

const $ = id => document.getElementById(id);
const value = key => String(document.querySelector(`[data-contact="${key}"]`)?.value || '').trim();
const shown = key => !document.querySelector(`[data-contact="${key}"]`)?.closest('label')?.hidden;

// Contact as columns (mockup 05): the name (salutation before it) over the location | how to reach you | where you live and the rest. Every detail
// shows, an empty one as "<label> not set" so a missing detail is seen; the Swiss-only Place of origin only when the form shows it.
export const CONTACT_ROWS = [[t('pagesProfile.name'), ['first_name', 'last_name']], [t('pagesProfile.salutation'), ['salutation']], [t('pagesCommon.email'), ['email']], [t('pagesStatus.phone'), ['phone']],
  [t('pagesCommon.location'), ['location']], [t('pagesStatus.street'), ['street']], [t('pagesStatus.postalCode'), ['postal_code']], [t('pagesFieldsStatus.origin'), ['place_of_origin']], [t('pagesFieldsStatus.birthDate'), ['birth_date']]];
const LINK_KEYS = ['linkedin', 'github', 'website'];
const CONTACT_KEYS = CONTACT_ROWS.flatMap(([, keys]) => keys);
// The icon lines of the 2nd and 3rd columns: [icon, label, keys].
export const CONTACT_LINES = [[['mail', t('pagesCommon.email'), ['email']], ['phone', t('pagesStatus.phone'), ['phone']]],
  [['home', t('pagesFieldsStatus.address'), ['street', 'postal_code']], ['calendar', t('pagesFieldsStatus.birthDate'), ['birth_date']], ['flag', t('pagesFieldsStatus.origin'), ['place_of_origin']]]];

const notSet = label => el('span', 'muted', t('pagesDynamicCvData.m133', {"label": label}));
export function contactView(read = value, visible = shown) {
  const joined = keys => keys.map(read).filter(Boolean).join(', ');
  const who = el('div', 'contact-who'), name = el('b', 'contact-name');
  const salutation = visible('salutation') && read('salutation');
  if (salutation) name.append(el('span', 'muted', `${salutation} `));
  name.append(['first_name', 'last_name'].map(read).filter(Boolean).join(' ') || notSet(t('pagesProfile.name')));
  who.append(name, read('location') ? el('span', 'muted', read('location')) : notSet(t('pagesCommon.location')));
  if (visible('salutation') && !salutation) who.append(notSet(t('pagesProfile.salutation')));
  const lines = group => {
    const list = el('ul', 'contact-lines');
    for (const [glyph, label, keys] of group.filter(([, , keys]) => keys.every(visible))) {
      const line = el('li');
      line.title = label;
      // A line of several details (Address: street, postal code) says each missing one, so none goes unseen.
      const missing = keys.filter(key => !read(key)).map(key => CONTACT_ROWS.find(([, row]) => row.includes(key))[0]);
      line.append(icon(glyph), ...(joined(keys) ? [el('span', '', joined(keys)), ...missing.map(part => notSet(`· ${part}`))] : [notSet(label)]));
      list.append(line);
    }
    return list;
  };
  return factColumns([{body: who}, ...CONTACT_LINES.map(group => ({body: lines(group)}))]);
}

// Professional links as columns: the site's icon, its name, the address in the link colour (GitHub only when its box shows: fitDetailsToCandidate).
export function linksView(read = value, visible = shown) {
  return factColumns([['linkedin', 'LinkedIn', 'linkedin'], ['github', 'GitHub', 'github'], ['website', t('pagesFieldsStatus.website'), 'link']].filter(([key]) => visible(key)).map(([key, label, glyph]) => {
    const address = read(key).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
    return {icon: glyph, label, value: address ? el('span', 'link-text', address) : el('span', 'muted', t('pagesCommon.notAdded'))};
  }));
}

const linesOf = key => [...(document.querySelector(`[data-facts="${key}"]`)?.querySelectorAll('.fact-line') || [])]
  .map(row => ({...factOf(row), used: Number(row.dataset.used) || 0, check: Boolean(row.querySelector('.ui-pill.tone-warn')), earlier: Boolean(row.querySelector('.ui-pill.tone-info'))}));

const PERMITS = {'yes, freely': 'helperMore.permitFreely', 'yes, with a permit': 'helperMore.permitWith', 'no, needs sponsorship': 'helperMore.permitNeeds'};
const inWords = line => (line.kind === 'per_country' && PERMITS[splitPermit(line.value).status] ? t(PERMITS[splitPermit(line.value).status]) : line.value);
/** One section's lines for About you's list (pages/known-about-you.js): {label, value in words, from (its note), check, focus: its control}. An unanswered zone or Nationality is listed empty. */
export function factRows(key) {
  const nodes = [...(document.querySelector(`[data-facts="${key}"]`)?.querySelectorAll('.fact-line') || [])];
  const concluded = key === 'eligibility' ? eligibilityOf(nodes.map(factOf)).rows.filter(row => row.from === 'nationality') : [];   // a zone the nationality opens is answered, not "Not set" (#2322)
  // Where a line is from: only what is known. A declaration says when it was confirmed and where it was used; another line's note is for the AI and stays in its editor.
  const from = (line, node) => (key === 'declarations' ? [line.note, Number(node.dataset.used) ? t('pagesCounts.declUsed', {count: Number(node.dataset.used)}) : ''].filter(Boolean).join(' ') : '');
  return nodes.map(node => {
    const line = factOf(node), own = concluded.find(row => row.label === line.label), asked = isAsked(line.value);
    return {label: line.label, value: own ? inWords({...own, kind: 'per_country'}) : asked ? '' : inWords(line), from: own || node.dataset.suggested ? t('screenAboutYou.fromNationality') : from(line, node), check: Boolean(node.querySelector('.ui-pill.tone-warn, .ui-pill.tone-info')), focus: () => node.querySelector('[data-fact-value]')};
  }).filter(line => line.label);
}
/** Contact's and Professional links' fields for the same list, one line each, only those their form shows. */
export function contactRows() {
  const line = (card, label, key) => ({card, label, value: value(key), from: '', check: Boolean(document.querySelector(`[data-contact="${key}"][data-proposed]`)), focus: () => document.querySelector(`[data-contact="${key}"]`)});
  const named = CONTACT_ROWS.flatMap(([label, keys]) => (keys.includes('first_name') ? [[label, 'first_name', keys]] : keys.map(key => [label, key, [key]])));
  return [...named.filter(([, key]) => shown(key)).map(([label, key, keys]) => ({...line('setting-contact', label, key), value: keys.map(value).filter(Boolean).join(' ')})),
    ...[['LinkedIn', 'linkedin'], ['GitHub', 'github'], [t('pagesFieldsStatus.website'), 'website']].filter(([, key]) => shown(key)).map(([label, key]) => line('setting-links', label, key))];
}

function drawFacts(key) {
  const into = document.querySelector(`[data-facts-read="${key}"]`);
  if (!into || into.dataset.loading) return;
  const lines = linesOf(key).filter(line => line.label);
  const eligibility = key === 'eligibility' ? eligibilityView(lines, chipLine) : null;
  const summary = key === 'availability' ? {shown: lines.length} : key === 'declarations' ? {notes: true} : undefined;
  into.replaceChildren(eligibility ? eligibility.node : !lines.length ? el('p', 'muted', t('pagesProfile.nothingYet')) : key === 'languages' ? languagesView(lines, chipLine) : summaryView(lines, summary));
  // One count in the card's title, not a mark on every line.
  const heading = into.closest('.panel')?.querySelector('.card-words h3');
  heading?.querySelector('.fact-check')?.remove();
  const badge = checkBadge(eligibility ? eligibility.check : checkCount(lines));
  if (badge) { badge.classList.add('fact-check'); heading?.append(badge); }
}

// The cards, their read boxes and how many of their own fields differ (for Done). The counts come from pages/details-drafts.js through initDetailsRead
// (passed in, so this file stays light: the drafts module reaches the whole page).
let changed = {contact: () => 0, facts: () => 0};
const CARDS = [
  {id: 'setting-contact', draw: () => $('contact-read')?.replaceChildren(contactView()), count: () => changed.contact(CONTACT_KEYS)},
  {id: 'setting-links', draw: () => $('links-view')?.replaceChildren(linksView()), count: () => changed.contact(LINK_KEYS)},
  {id: 'setting-eligibility', draw: () => drawFacts('eligibility'), count: () => changed.facts('eligibility')},
  {id: 'setting-availability', draw: () => drawFacts('availability'), count: () => changed.facts('availability')},
  {id: 'setting-languages', draw: () => drawFacts('languages'), count: () => changed.facts('languages')},
  {id: 'setting-declarations', draw: () => drawFacts('declarations'), count: () => changed.facts('declarations')},
];
const dones = new Map();

// Redraw every read view and Done from the boxes as they are now (after a read, an edit, a save or a discard).
export function refreshDetailsRead() {
  for (const card of CARDS) {
    if (!$(card.id)) continue;
    if (!isEditing($(card.id))) card.draw();
    dones.get(card.id)?.sync();
  }
}
// Save all / Discard all settled Your details: every editor with no change left closes (one whose save failed stays open with its drafts).
export function closeDetailsEditors() {
  for (const card of CARDS) if ($(card.id) && card.count() === 0) setEditing($(card.id), false);
  refreshDetailsRead();
}
export const editDetailsCard = id => { if ($(id)) { setEditing($(id), true); dones.get(id)?.sync(); } };

// counts: {contact(keys), facts(key)}: how many of those fields differ from what was read (details-drafts.js contactChangedIn, factsChangedIn).
export function initDetailsRead(counts) {
  changed = {...changed, ...counts};
  for (const card of CARDS) {
    const node = $(card.id);
    if (!node) continue;
    node.querySelector(CARD_EDIT)?.addEventListener('click', () => editDetailsCard(card.id));
    const done = doneButton(node, card.count);
    done.addEventListener('click', () => { card.draw(); document.dispatchEvent(new Event('details-changed')); });   // About you's list shows the card's lines again
    node.querySelector('[data-done-slot]')?.replaceChildren(done);
    dones.set(card.id, done);
  }
  document.addEventListener('details-changed', refreshDetailsRead);
  document.addEventListener('details-settled', closeDetailsEditors);
}
