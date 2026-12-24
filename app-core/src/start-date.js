// An earliest start date worked out by the code from the applicant's saved notice period, never the AI's own date (owner, 18 Dec 2026, via coordinator 27: "start date
// from notice period, or ask once and reuse"). The AI only reads the question and the saved notice (answer-facts.js FACT_RULE: start_asks); the code counts the days, as
// pay-convert.js does for a salary. A notice it cannot read stays what the AI said (a proposal the person answers once). Guarded by app-core/test/start-date.test.js.

/**
 * The answer call's start_asks (extension.js ANSWER_SCHEMA): the kind of availability requested, with the notice as the applicant saved it (notice false, amount 0, unit '' when none is saved)
 * and the date the answer names ('YYYY-MM-DD', '' when it names none: "immediately").
 */
export const START_ASKS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['field', 'kind', 'notice', 'amount', 'unit', 'month_end', 'date'],
    properties: { field: { type: 'string' }, kind: { type: 'string', enum: ['date', 'duration', 'both', 'unclear'] }, notice: { type: 'boolean' }, amount: { type: 'number' }, unit: { type: 'string', enum: ['day', 'week', 'month', ''] }, month_end: { type: 'boolean' },
      date: { type: 'string' } },
  },
};

const DAY_MS = 24 * 60 * 60 * 1000;
const LIMITS = { day: 366, week: 52, month: 12 };   // a notice longer than a year is not one this code trusts itself to count

const utcDay = (ms) => { const d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
const lastOfMonth = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
// `months` later on the same day, or that month's last day when it has fewer (30 Nov + 3 months = 28 Feb).
function addMonths(ms, months) {
  const d = new Date(ms), year = d.getUTCFullYear(), month = d.getUTCMonth() + months;
  return Date.UTC(year, month, Math.min(d.getUTCDate(), lastOfMonth(year, month)));
}

/**
 * The first day the applicant is free after a notice given today: `ask` {amount, unit: 'day'|'week'|'month', month_end: the notice runs to the end of the month it ends in}.
 * -> 'YYYY-MM-DD' (a date every form reads the same way), or null when the notice is not a whole number of days, weeks or months up to a year.
 */
export function startFromNotice(ask, { now = Date.now() } = {}) {
  const amount = ask?.amount, limit = LIMITS[ask?.unit];
  if (!limit || !Number.isInteger(amount) || amount < 0 || amount > limit) return null;
  const today = utcDay(now);
  let end = ask.unit === 'month' ? addMonths(today, amount) : today + amount * (ask.unit === 'week' ? 7 : 1) * DAY_MS;
  if (ask.month_end === true) { const d = new Date(end); end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), lastOfMonth(d.getUTCFullYear(), d.getUTCMonth())); }
  let start = end + DAY_MS;
  while (amount === 0 && !ask.month_end && [0, 6].includes(new Date(start).getUTCDay())) start += DAY_MS;   // no notice at all: the next working day, never a weekend
  return new Date(start).toISOString().slice(0, 10);
}

/**
 * Types a worked-out date only where the AI read a request for a date, as a fill resting on the saved notice period,
 * marked `computed` so the figure floor (answer-facts.js floorInventedFigure) knows the code made it. -> the answers; an unreadable notice leaves its answer as it was.
 */
export function applyStart(answers, starts, { now = Date.now() } = {}) {
  const byField = new Map((Array.isArray(starts) ? starts : []).map((ask) => [ask?.field, ask]));
  return answers.map((a) => {
    const ask = byField.get(a.field);
    if (!ask) return a;
    // Why (QA N08, 18 Dec 2026): a notice duration is a contract term. Its future start date is a different answer.
    if (ask.kind === 'unclear' || (ask.kind === 'duration' && (!ask.notice || ask.date || isoDay(a.value)))) {
      return { ...a, value: '', category: 'preference', use: 'propose', guess: undefined };
    }
    if (ask.kind === 'both') return withDate(a, ask, now);
    if (ask.kind !== 'date') return a;
    const date = ask.notice ? startFromNotice(ask, { now }) : null;
    if (date) return { ...a, value: date, use: 'fill', fact: 'notice_period', computed: 'notice', guess: undefined };
    return passed(ask.date, now) ? { ...a, value: '', use: 'propose', expired: true, guess: undefined } : a;
  });
}

/**
 * A question that asks for the notice and the start together is answered with both: the AI's sentence holds the saved notice, the code its date.
 * Why (24 Dec 2026, seen live): "What is your current availability, and what is your earliest possible start date?" was left to the person as "your own choice" though the notice was saved.
 * A sentence without its one place for the date, or a notice the code cannot count, is not typed.
 */
function withDate(a, ask, now) {
  const text = String(a.value || ''), day = ask.notice ? startFromNotice(ask, { now }) : null;
  if (day && ask.amount === 0 && !ask.month_end && text && !/[\d{]/.test(text)) return { ...a, use: 'fill', fact: 'notice_period', computed: 'notice', guess: undefined };   // "I can start immediately": true on any day it is read
  if (day && text.split('{date}').length === 2) return { ...a, value: text.replace('{date}', day), use: 'fill', fact: 'notice_period', computed: 'notice', guess: undefined };
  if (!ask.notice && text && !text.includes('{date}')) return passed(ask.date, now) ? { ...a, value: '', use: 'propose', expired: true, guess: undefined } : a;
  return { ...a, value: '', category: 'preference', use: 'propose', guess: undefined };
}

const isoDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '').trim());

// Why (QA on 0.9.65, 18 Dec 2026, #06, and A230, 23 Dec 2026, a kit drafted earlier typed a date already past: "Your earliest start date" offered as 1 November 2026, a saved date already past): a start date the answer names that is before today is
// asked again, never typed or offered for Use. The AI that wrote the answer reads the date out of it (the answer call's start_asks date, or a drafted kit's start_date, kit-dates.js);
// the code only compares it with today (UTC), never a word of the question.
export function passed(date, now) {
  if (!isoDay(date)) return false;
  const day = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(day) && day < utcDay(now);
}
