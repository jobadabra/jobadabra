// The saved text of the base-fact kinds that hold more than one part (owner, 17 Oct 2026: "Base facts fixed, AI the rest"): a salary (amount, currency, period,
// net or gross), a duration (a notice period), a work status per country, a language level, a range and a link. Each pair reads the text the store keeps and
// writes it back the same way; text the code cannot read gives empty parts, so the control shows it as it was written and nothing is lost.
// Pure (no DOM): guarded by test/unit/renderer/question-kinds-composite.test.js.
import {COMPOSITE} from './question-kind.js';
import {OLDER, STATUSES} from './work-eligibility.js';

export {STATUSES};

export const CURRENCIES_ALL = ['CHF', 'EUR', 'USD', 'GBP', 'AED', 'AUD', 'CAD', 'SEK'];
export const PERIODS = ['hour', 'day', 'week', 'month', 'year'];
export const BASES = ['gross', 'net'];
export const UNITS = ['day', 'week', 'month', 'year'];
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'native'];
export const hasNumber = text => /\d/.test(String(text ?? ''));

const NUMBER = String.raw`(\d[\d'’,.\s]*?)`;
const SALARY = new RegExp(String.raw`^${NUMBER}\s*([A-Z]{3})(?:\s*/\s*(${PERIODS.join('|')}))?(?:\s+(${BASES.join('|')}))?$`);

const PERIOD_WORDS = {hourly: 'hour', daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year', annually: 'year', annual: 'year'};
const CURRENCY_CODES = new Set(Intl.supportedValuesOf('currency'));
const one = values => { const set = new Set(values); return set.size === 1 ? set.values().next().value : ''; };

/** Explicit units written in a salary question. Competing units give no default for that part. */
export function salaryUnits(label) {
  const text = String(label ?? '');
  const currencies = (text.match(/\b[A-Z]{3}\b/g) || []).filter(code => CURRENCY_CODES.has(code));
  const direct = [...text.matchAll(/(?:\b(?:per|a)\s+|\/\s*)(hour|day|week|month|year)\b/gi)].map(match => match[1].toLowerCase());
  const frequencies = (text.toLowerCase().match(/\b(?:hourly|daily|weekly|monthly|yearly|annually|annual)\b/g) || []).map(word => PERIOD_WORDS[word]);
  const periods = [...direct, ...frequencies], bases = text.toLowerCase().match(/\b(?:gross|net)\b/g) || [];
  return {currency: one(currencies), period: one(periods), basis: one(bases),
    ambiguousCurrency: new Set(currencies).size > 1, ambiguousPeriod: new Set(periods).size > 1, ambiguousBasis: new Set(bases).size > 1};

}

// "150000 CHF/year gross" -> {number, currency, period, basis}; "95000 CHF" (an amount saved before this kind) has no period.
export function splitSalary(value) {
  const match = String(value ?? '').trim().match(SALARY);
  return match ? {number: match[1].trim(), currency: match[2], period: match[3] || '', basis: match[4] || ''} : {number: '', currency: '', period: '', basis: ''};
}
export function joinSalary({number = '', currency = '', period = '', basis = ''} = {}) {
  return String(number).trim() ? `${String(number).trim()} ${currency}${period ? `/${period}` : ''}${basis ? ` ${basis}` : ''}`.trim() : '';
}

const DURATION = new RegExp(String.raw`^(\d+)\s*(${UNITS.join('|')})s?(,\s*ends at month-end)?$`, 'i');
export function splitDuration(value) {
  const match = String(value ?? '').trim().match(DURATION);
  return match ? {number: match[1], unit: match[2].toLowerCase(), monthEnd: Boolean(match[3])} : {number: '', unit: '', monthEnd: false};
}
export function joinDuration({number = '', unit = '', monthEnd = false} = {}) {
  const count = String(number).trim();
  return count && unit ? `${count} ${unit}${Number(count) === 1 ? '' : 's'}${monthEnd ? ', ends at month-end' : ''}` : '';
}

// Why (28 Oct 2026, owner, #2322): one status per zone or country, the fixed set of renderer/work-eligibility.js; "needs visa" (the older word) reads as
// "no, needs sponsorship", "allowed" (which never said how) stays as written with a Check.
const PERMIT = new RegExp(String.raw`^(${[...STATUSES, ...Object.keys(OLDER)].join('|')})((?:\s*,.*)?)$`, 'i');
// "yes, with a permit" -> {status}; the words after a permit's status ("yes, with a permit, B permit") are the person's own and read as that status. Text the
// code cannot read -> {status: ''}, so the line is kept as written, never cut.
export function splitPermit(value) {
  const match = String(value ?? '').trim().match(PERMIT), word = match?.[1].toLowerCase() || '';
  return {status: (word in OLDER ? OLDER[word] : word) || ''};
}
/** {status} -> the one saved value ("yes, with a permit"); '' for a status outside STATUSES. */
export const joinPermit = ({status = ''} = {}) => (STATUSES.includes(status) ? status : '');

const RANGE = /^(\d{1,3})\s*[-–]\s*(\d{1,3})\s*%?$/;
export function splitRange(value) {
  const match = String(value ?? '').trim().match(RANGE);
  return match ? {from: match[1], to: match[2]} : {from: '', to: ''};
}
export const joinRange = ({from = '', to = ''} = {}) => (String(from).trim() && String(to).trim() ? `${String(from).trim()}–${String(to).trim()} %` : '');

// Only a web address; "javascript:" and the like are never a link.
export const isLink = text => /^https?:\/\/[^\s/$.?#][^\s]*$/i.test(String(text ?? '').trim());

// The saved text of a kind in its own wording, or '' when the code cannot read it (the line then stays as written, with its mark and a "Check").
export function canonical(kind, value) {
  const text = String(value ?? '').trim();
  if (kind === 'salary') return joinSalary(splitSalary(text));
  if (kind === 'duration') return joinDuration(splitDuration(text));
  if (kind === 'per_country') return joinPermit(splitPermit(text));
  if (kind === 'range') return joinRange(splitRange(text));
  if (kind === 'language') return LEVELS.find(level => level.toLowerCase() === text.toLowerCase()) || '';
  return kind === 'link' && isLink(text) ? text : '';
}
// A typed line kept as written (its "Check" chip on Your details, an item of the review queue: lib/details-review.js): one rule for both.
// Why (3 Nov 2026, owner): a language line with a part per language is exact when every part's level is one of LEVELS (the same rule as its per-part question).
const readable = (kind, value) => (kind === 'language' && !canonical(kind, value) ? languageParts(value).every(part => part.level && partIsExact(part)) : Boolean(canonical(kind, value)));
/** Whether a composite value (salary, duration, language…) is not yet in its kind's own wording: the line's "Check" chip and the review's "make it exact" item. A language line is exact when every part names a level. */
export const needsCheck = (kind, value) => COMPOSITE.includes(kind) && Boolean(String(value ?? '').trim()) && !readable(kind, value);

// A language line holds one part per language ("Romanian: Native; English: Fluent; French: B1", "Romanian (native), English"): each part is {name, level, raw}; a part
// is exact when its level is one of LEVELS. The review asks one question per inexact part, naming its language (owner, 3 Nov 2026: "What language is this question
// being asked for?"), and writes the picked level back into that part only.
const PART_SPLIT = /\s*[;\n]\s*|,\s*(?![^()]*\))/;
/** A language line -> its parts [{name, level, raw}], one per language; level is '' when the part names none. */
export function languageParts(value) {
  return String(value ?? '').split(PART_SPLIT).map(raw => raw.trim()).filter(Boolean).map(raw => {
    const match = raw.match(/^(.+?)\s*:\s*(.+)$/) || raw.match(/^([^()]+?)\s*\((.+)\)$/);
    return {name: (match ? match[1] : raw).trim(), level: match ? match[2].trim() : '', raw};
  });
}
/** A language part is exact when its level is one of LEVELS (any case). */
export const partIsExact = part => Boolean(canonical('language', part.level));
/** The line with part `index` set to `level` (the other parts as written, joined by "; "). */
export function withLevel(value, index, level) {
  return languageParts(value).map((part, at) => (at === index ? `${part.name}: ${level}` : part.raw)).join('; ');
}

// An AI-written canonical text keeps the original's meaning: every number appears once, in the value or in the note (no more, no fewer), the note's pieces are
// copied from the original word for word (pieces are joined with " · "), and a language level is one the original names.
const numbersOf = text => (String(text).match(/\d[\d'’,.]*\d|\d/g) || []).map(each => each.replace(/\D/g, ''));
const squash = text => String(text).replace(/\s+/g, ' ').trim().toLowerCase();
export const NOTE_JOIN = ' · ';
export function faithful(kind, original, text, note = '') {
  if (!canonical(kind, text)) return false;
  const pieces = String(note).split(NOTE_JOIN).map(squash).filter(Boolean);
  if (pieces.some(piece => !squash(original).includes(piece))) return false;
  if (kind === 'salary' || kind === 'duration' || kind === 'range') return [...numbersOf(original)].sort().join('|') === [...numbersOf(text), ...numbersOf(note)].sort().join('|');
  if (kind === 'language') return !note && squash(original).includes(squash(text));
  return !note && String(original).trim() === String(text).trim();
}
