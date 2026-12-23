// Profile → About you (owner, 23 Dec 2026: both drawings approved, "Yes, build it (Recommended)"): one tab in the place of Your details and What we learned. This file draws what the two
// share: the ring (how much of the last forms we answered), and one list of everything we know by topic, each line with its state, its source and one button. The editors, the drafts and
// the save bar stay where they were (pages/details-read.js, details-drafts.js, application-answers.js): a topic's editor sits under its lines and opens in place, so no line can be lost.
// Invariants: the list is read from the editors' own boxes and the answers page, never a second copy; the editors are never redrawn from here; a number without forms behind it is not shown.
// Guarded by test/unit/renderer/known-about-you.test.js.
import '../../i18n/screens-pages.js';
import '../../i18n/screens.js';
import {t} from '../../i18n/index.js';
import {number} from '../../i18n/format.js';
import {el, loadingCard, pill, tile, toggleOnBar} from '../components.js';
import {icon} from '../icons.js';
import {isEditing} from '../card-shell.js';
import {kept} from '../view-memory.js';
import {keyOf} from '../question-filter.js';
import {placeWords} from '../question-nav.js';
import {HOMES, MOST, SHOWN, VIEWS, askable, countsOf, ordered, percents, topicOfHeading, visible} from '../known-rows.js';
import {contactRows, editDetailsCard, factRows} from './details-read.js';
import {loadQuestions, questionsNow} from './jobs-questions.js';

const $ = id => document.getElementById(id);
const OLD_VIEWS = {review: 'check', new: 'check', saved: 'confirmed'};   // the names What we learned kept before
const savedView = OLD_VIEWS[kept('answers-view')] || kept('answers-view');
export const filters = {query: '', view: VIEWS.includes(savedView) ? savedView : 'all'};
const openTopics = new Set();
let learned = [], share, queueAsked = false;
const STATE = {confirmed: ['pagesCommon.confirmed', 'good'], check: ['screenAboutYou.toCheck', 'info'], guess: ['screenAboutYou.ourGuess', 'signal']};

// One line: its name, its value, its state, where it is from, its one button. `open()`: the editor under an answer's line while it is open.
function lineOf(row) {
  const line = el('div', `known-row${row.open ? ' is-open' : ''}`), [word, tone] = STATE[row.state] || [];
  const press = Object.assign(el('button', 'secondary small-btn', row.open ? t('pagesCommon.close') : row.action), {type: 'button', ariaLabel: `${row.action}: ${row.label}`});
  press.addEventListener('click', row.run);
  const words = el('div', 'known-words', Object.assign(el('b', '', row.label), {title: row.label}));
  if (row.under) words.append(el('span', 'muted small', row.under));
  line.append(words, el('span', row.value ? 'known-value' : 'known-value muted', row.value || t('pagesCommon.notSet')), word ? pill(t(word), tone) : el('span'), row.source || el('span'), press);
  if (row.value) line.children[1].title = row.value;
  toggleOnBar(line, row.edit || row.run);   // anywhere on the line, as before; on a guess it opens the answer, only the button confirms it
  return row.open ? [line, row.open()] : [line];
}

const sourceText = text => (text ? el('span', 'muted small known-source', text) : null);
const openEditor = (card, focus) => () => { editDetailsCard(card); drawKnown(); const box = $(card); box?.scrollIntoView?.({block: 'nearest'}); focus?.()?.focus?.(); };
// The person's own details as lines, read from their editors' boxes: drafts show at once, exactly as the old cards did.
function detailRows() {
  const rows = [];
  const add = (topic, card, line) => rows.push({topic, card, label: line.label, value: line.value, under: '', source: sourceText(line.from), state: !line.value ? 'empty' : line.check ? 'check' : 'confirmed',
    action: t(line.value ? 'screenCommon.edit' : 'screenAboutYou.add'), run: openEditor(card, line.focus)});
  for (const [home, topic] of Object.entries(HOMES)) for (const line of factRows(home)) add(topic, `setting-${home}`, line);
  for (const line of contactRows()) add('contact', line.card, line);
  return rows;
}
// The questions of Fill your details: one about a line shown marks that line to check; any other is a line of its own. Each opens the drawer at it, the one review flow.
function withQuestions(rows) {
  const openAt = (queue, start) => () => import('./question-review.js').then(review => review.openQuestionReview({queue, start}));
  for (const q of questionsNow().details || []) {
    const mine = rows.find(row => !row.queue && [q.details?.fact, q.question].some(name => name && keyOf(name) === keyOf(row.label)));
    const change = {state: 'check', queue: 'details', action: t(['which', 'conflict'].includes(q.details?.kind) ? 'screenAboutYou.choose' : q.value || mine?.value ? 'pagesCommon.check' : 'screenAboutYou.answer'), run: openAt('details', q.key)};
    if (mine) Object.assign(mine, change, {under: q.details?.source || ''});
    else rows.push({key: q.key, topic: 'asked', label: q.question, value: q.value || '', under: '', source: sourceText(placeWords(q.details?.where)), ...change});
  }
  return rows;
}
// An empty detail whose answer the answers page holds (LinkedIn in both) is one line, the one with the value: two lines would say "Not set" beside the answer.
function allRows() {
  const answered = new Set(learned.filter(row => row.value).map(row => keyOf(row.label)));
  return [...withQuestions(detailRows()).filter(row => row.state !== 'empty' || !answered.has(keyOf(row.label))), ...learned];
}

// The questions are read once when neither the start nor another screen did yet; their arrival draws the list again (questions-read).
function askQueue() { if (!questionsNow().read && !queueAsked) { queueAsked = true; loadQuestions().catch(() => {}); } }
/** The answers page's lines (pages/application-answers.js): {heading, label, value, under, state, source, action, run, open?}; `heading` '' = asked by a form, not on a heading yet. */
export function showLearned(rows) {
  askQueue();
  learned = rows.map(row => ({...row, topic: row.heading ? topicOfHeading(row.heading) : 'asked'}));
  drawKnown();
}

function toolbar(counts) {
  const box = $('known-toolbar');
  if (!box) return;
  if (!box.firstChild) {
    const search = Object.assign(el('input', ''), {type: 'search', id: 'known-search', placeholder: t('screenAboutYou.search'), ariaLabel: t('screenAboutYou.search')});
    search.addEventListener('input', () => { filters.query = search.value; drawKnown(); });
    const label = el('label', 'search-box'), views = el('div', 'segmented');
    label.append(icon('search'), search);
    views.setAttribute('role', 'group');
    views.setAttribute('aria-label', t('pagesCommon.show'));
    box.append(label, views);
  }
  const search = $('known-search');
  if (search.value !== filters.query) search.value = filters.query;
  const names = {all: 'pagesStatus.all', check: 'screenAboutYou.toCheck', guess: 'screenAboutYou.ourGuess', confirmed: 'pagesCommon.confirmed'};
  box.querySelector('.segmented').replaceChildren(...VIEWS.map(view => {
    const button = Object.assign(el('button', view === filters.view ? 'is-active' : '', t(names[view])), {type: 'button'});
    button.dataset.view = view;
    if (counts[view]) button.append(' ', pill(number(counts[view]), view === 'check' ? 'info' : 'neutral'));
    button.addEventListener('click', () => { filters.view = view; kept('answers-view', view); drawKnown(); });
    return button;
  }));
}

const READING = ['.contact-reading', '[data-loading]'];   // contact-reading.js, details-facts.js skeletons
function fillTopic(node, key, rows) {
  const narrowed = filters.view !== 'all' || !!filters.query.trim(), above = narrowed ? new Set() : new Set(askable(questionsNow()).slice(0, MOST).map(q => q.key));   // answered on the card above: not twice on one screen
  const all = rows.filter(row => row.topic === key && !(row.key && above.has(row.key)) && !(row.card && isEditing($(row.card)))), found = ordered(visible(all, filters));
  const whole = narrowed || openTopics.has(key), shown = whole ? found : found.filter((row, at) => at < SHOWN || row.open), known = key === 'asked' ? 0 : rows.filter(row => row.topic === key && row.value).length;
  const waits = !known && READING.some(mark => node.querySelector(mark));   // still being read: never "Not set" for what is not read yet
  node.querySelector('[data-known-rows]').replaceChildren(...(waits ? [loadingCard(t('pagesProfile.readingDetails'), [60, 80])] : shown.flatMap(lineOf)));
  node.querySelector('[data-known-count]').textContent = known ? t('screenAboutYou.answers', {count: known}) : '';
  const more = node.querySelector('[data-known-all]');
  more.hidden = waits || narrowed || found.length <= SHOWN;
  more.textContent = t(whole ? 'helperFlow.showFewer' : 'screenAboutYou.showAll');
  more.onclick = () => { if (!openTopics.delete(key)) openTopics.add(key); drawKnown(); };
  node.classList.toggle('is-empty', !found.length && !waits);   // its open editor still shows (known-about-you.css)
  return found.length;
}
// Other answers, and the questions forms asked: drawn whole each time, they hold no editor of Your details.
function extraTopic(key, title) {
  const node = el('section', 'known-topic'), head = el('header', 'known-topic-head'), count = el('span', 'muted small'), all = Object.assign(el('button', 'secondary small-btn'), {type: 'button'}), rows = el('div');
  node.dataset.knownTopic = key;
  count.dataset.knownCount = all.dataset.knownAll = rows.dataset.knownRows = '';
  head.append(icon(key === 'asked' ? 'help' : 'layers'), el('h4', '', title), count, all);
  node.append(head, rows);
  return node;
}
/** Draws the list again from what the editors and the answers page hold now. */
export function drawKnown() {
  const card = $('setting-answers');
  if (!card) return;
  const rows = allRows();
  toolbar(countsOf(rows));
  $('known-waiting').replaceChildren(...(rows.some(row => row.topic === 'asked') ? [extraTopic('asked', t('screenAboutYou.topicAsked'))] : []));
  $('known-more').replaceChildren(...(rows.some(row => row.topic === 'other') ? [extraTopic('other', t('screenAboutYou.topicOther'))] : []));
  let found = 0;
  for (const node of card.querySelectorAll('[data-known-topic]')) found += fillTopic(node, node.dataset.knownTopic, rows);
  const none = $('known-empty');
  none.hidden = found > 0;
  none.textContent = t(filters.query ? 'pagesActivityMore.nothingSearch' : 'screenAboutYou.nothingHere');
  drawShare(rows.filter(row => row.value).length);
}

const dot = (tone, count, words) => { const row = el('span', `known-legend is-${tone}`); row.append(el('i'), el('b', '', number(count)), words); return row; };
function drawShare(known) {
  const card = $('setting-share');
  if (!card || share === undefined) return;
  const part = share && percents(share), row = el('div', 'known-share-row'), words = el('div', 'known-share-words');
  if (!part) {
    words.append(el('h3', '', t('screenAboutYou.knowCount', {count: known})), el('p', 'muted', t('screenAboutYou.afterFirst')));
    row.append(tile('user', 'teal'), words);
  } else {
    const ring = el('div', 'known-ring', el('b', '', `${part.answered}%`)), legend = el('div', 'known-legends');
    ring.style.setProperty('--known', `${part.known}%`);
    ring.style.setProperty('--guessed', `${part.known + part.guessed}%`);
    legend.append(dot('known', share.known, t('screenAboutYou.fromYou')), dot('guessed', share.guessed, t('screenAboutYou.byGuess')), dot('left', share.left, t('screenAboutYou.leftYou')));
    words.append(el('h3', '', t('screenAboutYou.share', {percent: part.answered})), el('p', 'muted', t('screenAboutYou.counted', {forms: t('screenAboutYou.lastForms', {count: share.forms}), total: number(part.total)})));
    row.append(ring, words, legend);
  }
  card.replaceChildren(row);
}

/** The tab opens: the lists and the share are read, the list drawn from what is here. */
export function openKnown() {
  askQueue();
  drawKnown();
  Promise.resolve().then(() => window.pilot.answeredShare?.()).then(found => { share = found || null; drawKnown(); }, () => {});   // unread: no card content, never a wrong number
}
document.addEventListener?.('details-reading', drawKnown);
document.addEventListener?.('details-changed', drawKnown);
document.addEventListener?.('details-settled', drawKnown);
document.addEventListener?.('questions-read', drawKnown);
