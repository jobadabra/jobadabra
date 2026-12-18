// An earliest start date worked out by the code from the applicant's saved notice period, never the AI's own date (owner, 18 Dec 2026, via coordinator 27: "start date
// from notice period, or ask once and reuse"). The AI only reads the question and the saved notice (answer-facts.js FACT_RULE: start_asks); the code counts the days, as
// pay-convert.js does for a salary. A notice it cannot read stays what the AI said (a proposal the person answers once). Guarded by app-core/test/start-date.test.js.

/** The answer call's start_asks (extension.js ANSWER_SCHEMA): per start question, the notice as the applicant saved it. */
export const START_ASKS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['field', 'amount', 'unit', 'month_end'],
    properties: { field: { type: 'string' }, amount: { type: 'number' }, unit: { type: 'string', enum: ['day', 'week', 'month'] }, month_end: { type: 'boolean' } },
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
  return new Date(end + DAY_MS).toISOString().slice(0, 10);
}

/**
 * Types the worked-out date into each field `starts` lists (the AI's start_asks: {field, amount, unit, month_end}), as a fill resting on the saved notice period,
 * marked `computed` so the figure floor (answer-facts.js floorInventedFigure) knows the code made it. -> the answers; an unreadable notice leaves its answer as it was.
 */
export function applyStart(answers, starts, { now = Date.now() } = {}) {
  const byField = new Map((Array.isArray(starts) ? starts : []).map((ask) => [ask?.field, ask]));
  return answers.map((a) => {
    const date = byField.has(a.field) ? startFromNotice(byField.get(a.field), { now }) : null;
    return date ? { ...a, value: date, use: 'fill', fact: 'notice_period', computed: 'notice', guess: undefined } : a;
  });
}
