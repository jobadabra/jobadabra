// The one answer control for a question, drawn from its kind (renderer/question-kind.js formatFor): a text field, a paragraph box, Yes / No, the form's own
// options (a segmented choice when they are few and short, else a menu), several picks, a date or an amount (renderer/question-control-values.js). Built from the shared parts (.segmented, a native select): no CSS
// of its own. Used by Jobs → Answer once and Profile → Application answers; the value it gives is the meaning the fill maps to each form's own options.
// Guarded by test/unit/renderer/question-control.test.js.
import '../i18n/screens-helpers.js';
import '../i18n/screens.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';
import {COMPOSITE, KINDS, KIND_NAMES, joinPicks, picksOf} from './question-kind.js';
import {isAsked} from './work-eligibility.js';
import {multiSelect} from './multi-select.js';
import {compositeControl} from './question-control-composite.js';
import {amountControl, dateControl, refresh, savedAs, segmented} from './question-control-values.js';

const KIND_TEXT = {text: 'helperMore.kindText', long_text: 'helperMore.kindLong', single: 'helperMore.kindSingle', multi: 'helperMore.kindMulti', yes_no: 'helperMore.kindYesNo', date: 'helperMore.kindDate', amount: 'helperMore.amount', salary: 'helperMore.kindSalary', duration: 'helperMore.kindDuration', link: 'helperMore.kindLink', per_country: 'helperMore.kindCountry', language: 'helperMore.kindLanguage', range: 'helperMore.kindRange'};

const FEW = 3, SHORT = 18, FEW_PICKS = 6;
const segmentedOk = (options, most) => options.length <= most && options.every(option => option.length <= SHORT);

// How several picks are held in the control's one value. Saved answers are words ("English, French"). The drawer's picks are an exact list: an option may hold a comma ("Python (pandas, NumPy)"), and the form takes its own words only.
const WORDS = {read: picksOf, write: joinPicks};
const listOf = value => { try { const list = JSON.parse(value || '[]'); return Array.isArray(list) ? list : []; } catch { return []; } };   // words typed before the page called it a several-choice question are no picks
const EXACT = {read: (value, options) => { const picks = listOf(value); return options.filter(option => picks.includes(option)); }, write: picks => (picks.length ? JSON.stringify(picks) : '')};
/** The picks an `exact` control's value holds, and that value for a list of picks. */
export const exactPicks = {of: EXACT.read, value: EXACT.write};
const toggled = (options, picks, option) => options.filter(each => (each === option ? !picks.includes(each) : picks.includes(each)));

// A long list of options to tick, as the Jobs filter draws it (multi-select.js).
function severalMenu(options, {read, set, ariaLabel, label}) {
  const node = el('div', 'qa-several'), button = Object.assign(el('button', 'select-button'), {type: 'button', ariaLabel});
  const picks = () => EXACT.read(read(), options);
  const paint = () => control.render({groups: [{name: ariaLabel, options: options.map(option => ({id: option, label: label(option)}))}], selected: picks(), face: picks().length ? picks().map(label).join(', ') : t('helperMore.choose'), canClear: picks().length > 0});
  const control = multiSelect(button, {label: ariaLabel, clearWord: t('screenCommon.clear'), onToggle: id => { set(EXACT.write(toggled(options, picks(), id))); paint(); }, onClear: () => { set(''); paint(); }});
  paint();
  node.append(button);
  return node;
}

// Draw display labels separately from canonical options; native multi-select changes must never rewrite its selection through .value.
function choiceControl(control, options, {read, set, change, ariaLabel, chips, optionLabel, exact}) {
  const label = option => control === 'yes_no' ? t(option === 'Yes' ? 'helperMore.answerYes' : 'helperMore.answerNo') : optionLabel(option);
  if (control === 'yes_no' || (control === 'single' && segmentedOk(options, chips ? FEW_PICKS : FEW))) {
    const isOn = option => option.toLowerCase() === read().toLowerCase();
    return segmented(options, isOn, (option, group) => { set(isOn(option) ? '' : option); refresh(group, isOn); }, ariaLabel, label);
  }
  if (control === 'single') {
    const node = Object.assign(el('select', ''), {ariaLabel}), current = read();
    node.append(new Option(t('helperMore.choose'), ''));
    // A saved answer outside the known options stays available exactly as written.
    if (current && !options.some(option => option.toLowerCase() === current.toLowerCase())) node.append(new Option(current, current));
    for (const option of options) node.append(new Option(label(option), option));
    node.value = options.find(option => option.toLowerCase() === current.toLowerCase()) || current;
    node.addEventListener('change', () => change(node.value));
    return node;
  }
  if (segmentedOk(options, FEW_PICKS)) {
    const held = exact ? EXACT : WORDS, isOn = option => held.read(read(), options).includes(option);
    return segmented(options, isOn, (option, group) => {
      set(held.write(toggled(options, held.read(read(), options), option)));
      refresh(group, isOn);
    }, ariaLabel, label);
  }
  if (exact) return severalMenu(options, {read, set, ariaLabel, label});
  const node = Object.assign(el('select', ''), {multiple: true, ariaLabel, size: Math.min(6, options.length)});
  const picks = picksOf(read(), options);
  for (const option of options) node.append(new Option(label(option), option, false, picks.includes(option)));
  node.addEventListener('change', () => change(joinPicks([...node.selectedOptions].map(option => option.value))));
  return node;
}

// format: {control, options}; value: the saved answer ('' = none); onChange(value). `exact` (several picks only): the value is their exact list (exactPicks), a long one in a menu. -> the control node (its .value reads the current answer).
/** A one-line answer that shows a long value whole: a box one line high that grows with its text, then scrolls (A218, 22 Dec 2026). It takes no line breaks, as the form's field takes none. */
export function lineBox(value = '', placeholder = '', ariaLabel = '') {
  const node = Object.assign(el('textarea', 'line-box'), {value, placeholder, ariaLabel, rows: 1});
  node.dataset.line = 'true';
  node.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) event.preventDefault(); });
  node.addEventListener('input', () => { if (/[\r\n]/.test(node.value)) node.value = node.value.replace(/\s*[\r\n]+\s*/g, ' '); });
  return node;
}

/** Draw localized choice labels separately from canonical saved values and callback payloads. */
export function answerControl(format, value, onChange, {placeholder = t('helperMore.yourAnswer'), ariaLabel = t('helperMore.answer'), chips = false, optionLabel = value => value, exact = false} = {}) {
  const control = format?.control || 'text', options = format?.options || [];
  let current = String(value ?? '');
  const set = next => { current = next; node.value = next; onChange(next); };
  const change = next => { current = next; onChange(next); };
  let node;
  if (['yes_no', 'single', 'multi'].includes(control)) {
    node = choiceControl(control, options, {read: () => current, set, change, ariaLabel, chips, optionLabel, exact});
  } else if (control === 'date') {
    node = dateControl(format, current, change, {ariaLabel});
  } else if (control === 'amount') {
    node = amountControl(format, current, change, {ariaLabel});
  } else if (COMPOSITE.includes(control)) {
    node = compositeControl(control, format, current, change, {ariaLabel, placeholder});
  } else if (control === 'number') {
    node = Object.assign(el('input', ''), {type: 'number', value: current, placeholder, ariaLabel, step: 'any'});
    node.addEventListener('input', () => { current = node.value; onChange(current); });
  } else if (control === 'line') {
    node = lineBox(current, placeholder, ariaLabel);
    node.addEventListener('input', () => { current = node.value; onChange(current); });
  } else if (control === 'textarea') {
    node = Object.assign(el('textarea', ''), {value: current, placeholder, ariaLabel, rows: 3});
    node.addEventListener('input', () => { current = node.value; onChange(current); });
  } else {
    node = Object.assign(el('input', ''), {type: 'text', value: current, placeholder, ariaLabel});
    node.addEventListener('input', () => { current = node.value; onChange(current); });
  }
  // Why (28 Oct 2026, owner's screenshot): a value still asked (the template's marker) is no saved answer, and neither are an `exact` control's picks (given now, for this form), so none is drawn as "Saved as".
  // A saved answer no option names stays visible as written under the choices ("Saved as: …"), never hidden behind nothing picked; a menu shows it as a choice.
  if (node.classList.contains('segmented') && !exact) node.dataset.savedValue = current;   // the shot's check: a saved value its choice does not show (scripts/cut-fields.mjs)
  if (current && !exact && !isAsked(current) && ['yes_no', 'single', 'multi'].includes(control) && node.tagName !== 'SELECT' && !options.some(option => option.toLowerCase() === current.toLowerCase()) && !picksOf(current, options).length) {
    const wrap = el('div', 'qa-values');
    wrap.append(node, savedAs(current));
    node = wrap;
  }
  if (node.tagName === 'DIV' && !('complete' in node)) Object.defineProperty(node, 'value', {get: () => current, set: next => { current = next; }, configurable: true});
  // .complete: the answer can be confirmed (a date that also asks about constraints needs them chosen too).
  if (!('complete' in node)) Object.defineProperty(node, 'complete', {get: () => String(node.value ?? '').trim() !== '', configurable: true});
  node.dataset.answerKind = format?.kind || 'text';
  return node;
}

// "Answer as": the person changes a question's kind (it is written to the store with the question). onPick(kind).
export function kindPicker(kind, onPick) {
  const node = Object.assign(el('select', ''), {ariaLabel: t('helperMore.answerAs')});
  for (const each of KINDS) node.append(new Option(t(KIND_TEXT[each]) || KIND_NAMES[each], each));
  node.value = KINDS.includes(kind) ? kind : 'text';
  node.addEventListener('change', () => onPick(node.value));
  return node;
}
