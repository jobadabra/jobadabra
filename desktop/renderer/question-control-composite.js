// The answer controls of the base-fact kinds that hold more than one part (owner, 17 Oct 2026: "Base facts fixed, AI the rest"): a salary (amount, currency,
// period, net or gross), a notice period, work status per country, a language level, a percentage range and a link. Each is a composite (a div whose .value
// is the saved text, renderer/question-values.js) built from native inputs and the shared .segmented; text the kind cannot read stays visible as it was
// written and still counts as an answer, so nothing is lost. Layout in question-review.css (.qa-values). Guarded by test/unit/renderer/question-kinds-composite.test.js.
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';
import {composite, refresh, savedAs, segmented} from './question-control-values.js';
import {BASES, CURRENCIES_ALL, LEVELS, PERIODS, UNITS, joinDuration, joinPermit, joinRange, joinSalary, languageParts, partIsExact, salaryUnits, splitDuration, splitPermit, splitRange, splitSalary, withLevel} from './question-values.js';
import {STATUSES, STATUS_NAMES} from './work-eligibility.js';

const VALUE_TEXT = {year: 'periodYear', month: 'periodMonth', week: 'periodWeek', day: 'periodDay', hour: 'periodHour', net: 'basisNet', gross: 'basisGross', native: 'nativeLevel'};
const valueText = value => VALUE_TEXT[value] ? t(`helperMore.${VALUE_TEXT[value]}`) : value;
const PERMIT_TEXT = {'Yes, freely': 'permitFreely', 'Yes, with a permit': 'permitWith', 'No, needs sponsorship': 'permitNeeds'};
const PERMIT_HINT = {'Yes, freely': 'permitFreeHint', 'Yes, with a permit': 'permitWithHint', 'No, needs sponsorship': 'permitNeedsHint'};

const input = (type, value, ariaLabel, placeholder = '') => Object.assign(el('input', ''), {type, value, ariaLabel, placeholder});
function menu(options, value, ariaLabel, blank = '', labelFor = option => option) {
  const node = Object.assign(el('select', ''), {ariaLabel});
  if (blank) node.append(new Option(blank, ''));
  for (const each of options) node.append(new Option(labelFor(each), each));
  node.value = value;
  return node;
}

// An unreadable saved text is the answer until a part is chosen.
const readable = (raw, parts) => raw && !parts;

function salary(format, raw, onChange, label) {
  const saved = splitSalary(raw), requested = salaryUnits(label);
  const keys = ['currency', 'period', 'basis'];
  const explicit = Object.values(requested).some(Boolean) || format.requireSalaryUnits;
  const defaults = explicit ? requested : {currency: format.options?.[0] || 'CHF', period: 'year', basis: 'gross'};
  const state = saved.number || (raw && !explicit) ? saved : {number: '', ...defaults};
  const currencies = [...new Set([...(format.options?.length ? format.options : CURRENCIES_ALL), requested.currency, state.currency].filter(Boolean))];
  const ambiguities = [requested.ambiguousCurrency, requested.ambiguousPeriod, requested.ambiguousBasis];
  const unconfirmed = new Set(keys.filter((_, at) => ambiguities[at]));
  const shown = key => unconfirmed.has(key) ? '' : state[key];
  const invalid = key => unconfirmed.has(key) || Boolean(requested[key] && state[key] && state[key] !== requested[key]);
  const answer = () => (state.number ? joinSalary(state) : readable(raw, saved.number) ? raw : '');
  const complete = () => Boolean(answer()) && (!explicit || (Boolean(state.number) && keys.every(key => state[key] && !invalid(key))));
  const node = composite(answer, complete);
  const number = input('number', state.number, label, t('helperMore.amount'));
  const parts = [menu(currencies, shown('currency'), t('helperMore.currencyLabel', {label}), t('helperMore.currencyLabel', {label: ''}).replace(/^[:\s]+/, '')),
    menu(PERIODS, shown('period'), t('helperMore.periodLabel', {label}), t('helperMore.perBlank'), valueText),
    menu(BASES, shown('basis'), t('helperMore.basisLabel', {label}), t('helperMore.basisBlank'), valueText)];
  const validate = () => parts.forEach((part, at) => part.setAttribute('aria-invalid', String(invalid(keys[at]))));

  number.addEventListener('input', () => { state.number = number.value; onChange(answer()); });
  parts.forEach((part, at) => part.addEventListener('change', () => {
    const key = keys[at];
    state[key] = part.value;
    if (part.value) unconfirmed.delete(key);
    validate();
    onChange(answer());
  }));
  node.append(number, ...parts);
  validate();
  if (raw && (!saved.number || keys.some(invalid))) node.append(savedAs(raw));
  return node;
}

function duration(raw, onChange, label) {
  const start = splitDuration(raw), state = {number: start.number, unit: start.unit || 'month', monthEnd: start.monthEnd};
  const answer = () => (state.number ? joinDuration(state) : readable(raw, start.number) ? raw : '');
  const node = composite(answer, () => Boolean(answer()));
  const number = input('number', state.number, label, t('helperMore.howMany'));
  const unit = menu(UNITS, state.unit, t('helperMore.unitLabel', {label: label}), '', valueText);
  const end = Object.assign(el('input', ''), {type: 'checkbox', checked: state.monthEnd, ariaLabel: t('helperMore.monthEndLabel', {label: label})});
  number.addEventListener('input', () => { state.number = number.value; onChange(answer()); });
  unit.addEventListener('change', () => { state.unit = unit.value; onChange(answer()); });
  end.addEventListener('change', () => { state.monthEnd = end.checked; onChange(answer()); });
  node.append(number, unit, el('label', 'muted small', t('helperMore.monthEnd')), end);
  if (readable(raw, start.number)) node.append(savedAs(raw));
  return node;
}

// A zone's status (renderer/work-eligibility.js): three chips, nothing more. Why (28 Oct 2026, owner): a permit's date or country is "a bit too much".
function permit(raw, onChange, label) {
  const start = splitPermit(raw), state = {...start};
  // A saved value with words after its status ("yes, with a permit, B permit") is kept as written until another status is picked: never cut in silence.
  const answer = () => (state.status ? (state.status === start.status ? String(raw).trim() : joinPermit(state)) : readable(raw, start.status) ? raw : '');
  const node = composite(answer, () => Boolean(answer()));
  node.classList.add('qa-permit');
  const isOn = option => STATUS_NAMES[state.status] === option;
  const group = segmented(STATUSES.map(each => STATUS_NAMES[each]), isOn, (option, each) => {
    state.status = isOn(option) ? '' : STATUSES.find(key => STATUS_NAMES[key] === option); refresh(each, isOn); onChange(answer());
  }, label, option => t(`helperMore.${PERMIT_TEXT[option]}`));
  group.querySelectorAll('button').forEach(button => { button.title = t(`helperMore.${PERMIT_HINT[button.dataset.choiceValue]}`); });
  node.append(group);
  if (readable(raw, start.status)) node.append(savedAs(raw));
  return node;
}

function range(raw, onChange, label) {
  const start = splitRange(raw), state = {...start};
  const answer = () => (state.from && state.to ? joinRange(state) : readable(raw, start.from) ? raw : '');
  const node = composite(answer, () => Boolean(answer()));
  const from = input('number', state.from, t('helperMore.fromLabel', {label: label}), t('helperMore.from')), to = input('number', state.to, t('helperMore.toLabel', {label: label}), t('helperMore.to'));
  from.addEventListener('input', () => { state.from = from.value; onChange(answer()); });
  to.addEventListener('input', () => { state.to = to.value; onChange(answer()); });
  node.append(from, el('span', 'muted small', '–'), to, el('span', 'muted small', '%'));
  if (readable(raw, start.from)) node.append(savedAs(raw));
  return node;
}

// A level as chips (the common scale); a saved word outside it ("fluent") stays visible as written and counts as the answer until a level is picked.
function language(raw, onChange, label, format) {
  const parts = languageParts(raw);
  // Why (5 Nov 2026, #3224 /code-review): the review queue asks ONE language's level (format.single, value = what was written, "Fluent (business)"): plain chips, never rows; a one-part line gets rows only when its level is a known one, so free words ("English (native) and French (B1)") stay as written under "Saved as".
  if (!format?.single && (parts.length > 1 || partIsExact(parts[0] || {}))) return languageLines(raw, parts, onChange, label);
  const level = LEVELS.find(each => each.toLowerCase() === raw.toLowerCase()) || '';
  let current = level;
  const answer = () => current || (raw && !level ? raw : '');
  const node = composite(answer, () => Boolean(answer()));
  const isOn = option => option === current;
  node.append(segmented(LEVELS, isOn, (option, group) => { current = isOn(option) ? '' : option; refresh(group, isOn); onChange(answer()); }, label, valueText));
  if (raw && !level) node.append(savedAs(raw));
  return node;
}

// A line that names its languages ("English (native), French (A2)"): one row per language, its name beside its own level chips, so each level belongs to a
// language the person can see (#3224); a level not changed stays as written, one picked rewrites that part only (question-values.js withLevel).
// Why (5 Nov 2026, #3224): the single-level chips drew only A1..native for a multi-language answer, with the names left in "Saved as".
function languageLines(raw, parts, onChange, label) {
  let current = raw;
  const levelOf = at => LEVELS.find(each => each.toLowerCase() === languageParts(current)[at]?.level.toLowerCase()) || '';
  const node = composite(() => current, () => Boolean(current));
  parts.forEach((part, at) => {
    const isOn = option => option === levelOf(at);
    const row = el('div', 'qa-language');
    row.append(el('span', 'qa-language-name', part.name), segmented(LEVELS, isOn, (option, group) => {
      if (isOn(option)) return;   // the level already shown: nothing to rewrite
      current = withLevel(current, at, option); refresh(group, isOn); onChange(current);
    }, `${label}: ${part.name}`, valueText));
    if (!partIsExact(part)) row.append(savedAs(part.raw));   // Why (5 Nov 2026, #3285 Gitar): a level outside the scale ("German (fluent)") shows no chip, so what was written stays visible
    node.append(row);
  });
  return node;
}

function link(raw, onChange, label, placeholder) {
  const node = input('url', String(raw ?? ''), label, placeholder || 'https://');
  node.addEventListener('input', () => onChange(node.value.trim()));
  return node;
}

// control: a kind of renderer/question-kind.js COMPOSITE; format: {options}; value: the saved text; onChange(text).
export function compositeControl(control, format, value, onChange, {ariaLabel = t('helperMore.answer'), placeholder = ''} = {}) {
  const raw = String(value ?? '').trim();
  if (control === 'salary') return salary(format, raw, onChange, ariaLabel);
  if (control === 'duration') return duration(raw, onChange, ariaLabel);
  if (control === 'per_country') return permit(raw, onChange, ariaLabel);
  if (control === 'range') return range(raw, onChange, ariaLabel);
  if (control === 'language') return language(raw, onChange, ariaLabel, format);
  return link(raw, onChange, ariaLabel, placeholder);
}
