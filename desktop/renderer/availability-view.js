// Availability & compensation as one entry per fact (A307, owner, 24 Dec 2026): a fact's other wordings fold under it ("Forms asked this in 4 other ways"), a salary said per country is one small table,
// and a fact with two saved answers asks which is right, in place. Draws only; the pick is lib/fact-choice.js. Guard: test/unit/renderer/availability-view.test.js.
import '../i18n/screens-helpers.js';
import '../i18n/screens-pages.js';
import {number} from '../i18n/format.js';
import {t} from '../i18n/index.js';
import {el, pill} from './components.js';
import {groupFacts} from './fact-group.js';
import {splitSalary} from './question-values.js';

const PERIOD = {hour: 'periodHour', day: 'periodDay', week: 'periodWeek', month: 'periodMonth', year: 'periodYear'}, BASIS = {net: 'basisNet', gross: 'basisGross'};
/** Pure: "118000 CHF/year" as the app's language writes it ("118,000 CHF/year"); any other text as it was saved. */
export function amountText(value) {
  const {number: digits, currency, period, basis} = splitSalary(value), plain = digits.replace(/[\s.,'’](?=\d{3}(?!\d))/g, '');
  if (!/^\d+$/.test(plain)) return String(value ?? '').trim();
  return `${number(Number(plain))} ${currency}${period ? `/${t(`helperMore.${PERIOD[period]}`)}` : ''}${basis ? ` ${t(`helperMore.${BASIS[basis]}`)}` : ''}`;
}

const answerNode = group => (group.answers.length > 1 ? pill(t('pagesFactWays.answers', {count: group.answers.length}), 'warn') : el('span', 'fact-sum-value', amountText(group.line.value)));
function waysFold(ways) {
  if (!ways.length) return [];
  const fold = el('details', 'plain fact-ways');
  fold.append(el('summary', 'muted small', t('pagesFactWays.ways', {count: ways.length})), ...ways.map(way => el('p', 'muted small', way)));
  return [fold];
}
const notedOn = (node, group) => { if (group.line.note) node.title = group.line.note; return node; };
function cell(group) {
  const node = notedOn(el('div', 'fact-sum-cell'), group);
  node.append(el('span', 'fact-sum-label', group.line.label), answerNode(group), ...waysFold(group.ways));
  return node;
}

// "Salary expectation, Switzerland" and "Salary expectation, Germany": the same words before the comma, by shape; one alone stays a line of its own.
const headOf = group => (group.line.kind === 'salary' && group.line.label.includes(',') ? group.line.label.slice(0, group.line.label.indexOf(',')).trim() : '');
function tableCell(head, groups) {
  const node = el('div', 'fact-sum-cell'), table = el('dl', 'fact-places');
  for (const group of groups) {
    const value = el('dd', '');
    value.append(answerNode(group));
    table.append(notedOn(el('dt', 'muted', group.line.label.slice(head.length).replace(/^[\s,]+/, '')), group), value);
  }
  node.append(el('span', 'fact-sum-label', head), table, ...waysFold(groups.flatMap(group => group.ways)));
  return node;
}

function choiceNode(group, onPick) {
  const box = el('div', 'fact-choice'), {length} = group.answers;
  box.append(el('b', '', length === 2 ? t('pagesFactWays.which', {fact: group.line.label}) : t('pagesFactWays.whichMany', {fact: group.line.label, count: length})));
  for (const {value, labels} of group.answers) {
    const row = el('div', 'fact-choice-row'), text = el('div', 'fact-choice-words'), use = Object.assign(el('button', 'secondary small-btn', t('pagesFactWays.use')), {type: 'button'});
    use.setAttribute('aria-label', `${t('pagesFactWays.use')}: ${amountText(value)}`);
    use.addEventListener('click', () => onPick(group.line.label, value, box));
    text.append(el('span', 'fact-sum-value', amountText(value)), el('span', 'muted small', labels.length === 1 ? t('pagesFactWays.savedFor', {question: labels[0]}) : t('pagesFactWays.savedForMany', {count: labels.length})));
    row.append(text, use);
    box.append(row);
  }
  box.append(el('p', 'muted small', t('pagesFactWays.until')));
  return box;
}

/** lines: the section's lines with their wordings (lib/fact-ways.js); onPick(fact, value, box): the person pressed "Use this". -> the card's read view. */
export function availabilityView(lines, onPick = () => {}) {
  const groups = groupFacts(lines.filter(line => line.label && String(line.value ?? '').trim())), box = el('div', 'fact-sum'), grid = el('div', 'fact-sum-grid fact-ways-grid'), drawn = new Set();
  for (const group of groups) {
    const head = headOf(group), mates = head ? groups.filter(each => headOf(each).toLowerCase() === head.toLowerCase()) : [];
    if (drawn.has(group)) continue;
    if (mates.length > 1) { mates.forEach(each => drawn.add(each)); grid.append(tableCell(head, mates)); } else grid.append(cell(group));
  }
  box.append(grid, ...groups.filter(group => group.answers.length > 1).map(group => choiceNode(group, onPick)));
  return box;
}
