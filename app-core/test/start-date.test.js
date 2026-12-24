// An earliest start date is worked out by the code from the saved notice period, never typed as the AI's own date (owner, 18 Dec 2026, via coordinator 27: "start date
// from notice period, or ask once and reuse"). The owner's case: lyceum's "Your earliest start date" was held as a proposal, because the AI's computed date had no saved digits.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerForm } from '../src/extension.js';
import { startFromNotice, applyStart } from '../src/start-date.js';

const DEC_18 = Date.parse('2026-12-18T10:00:00Z');

test('a notice period becomes the first free day after it, as a date; a notice ending at a month end runs to the end of that month', () => {
  assert.equal(startFromNotice({ amount: 1, unit: 'month', month_end: false }, { now: DEC_18 }), '2027-01-19');
  assert.equal(startFromNotice({ amount: 2, unit: 'month', month_end: true }, { now: DEC_18 }), '2027-03-01', 'two months end 18 Feb, then run to the end of February');
  assert.equal(startFromNotice({ amount: 2, unit: 'week', month_end: false }, { now: DEC_18 }), '2027-01-02');
  assert.equal(startFromNotice({ amount: 0, unit: 'day', month_end: false }, { now: DEC_18 }), '2026-12-21', 'free now: tomorrow');
  assert.equal(startFromNotice({ amount: 3, unit: 'month', month_end: false }, { now: Date.parse('2026-11-30T10:00:00Z') }), '2027-03-01', 'a short month: no 30 February');
});

test('an unreadable notice is never turned into a date', () => {
  for (const bad of [{ amount: -1, unit: 'month' }, { amount: 1.5, unit: 'month' }, { amount: 1, unit: 'year' }, { amount: 13, unit: 'month' }, { amount: 400, unit: 'day' }, null]) {
    assert.equal(startFromNotice(bad, { now: DEC_18 }), null, JSON.stringify(bad));
  }
});

test('applyStart types the date for each listed field and leaves every other answer alone', () => {
  const answers = [{ field: 'start', value: '', use: 'propose', fact: 'notice_period' }, { field: 'other', value: '8', use: 'fill', fact: 'years_experience' }];
  const out = applyStart(answers, [{ field: 'start', kind: 'date', notice: true, amount: 3, unit: 'month', month_end: false }], { now: DEC_18 });
  assert.deepEqual([out[0].value, out[0].use, out[0].fact, out[0].computed], ['2027-03-19', 'fill', 'notice_period', 'notice']);
  assert.deepEqual(out[1], answers[1]);
  assert.deepEqual(applyStart(answers, [{ field: 'start', kind: 'date', notice: true, amount: 1, unit: 'year' }], { now: DEC_18 })[0], answers[0], 'unreadable: it stays what the AI said');
});

const ask = async (fields, answers, start_asks, profile = '# Alex\nNotice period: three months', seen = []) => {
  const client = { messages: { create: async () => ({ stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: JSON.stringify({ eligible: true, eligibility_note: '', pay_asks: [], start_asks, answers }) }] }) } };
  const env = { PROFILE_TEXT: profile, ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', SEARCH_TEXT: '', CV_FACTS_TEXT: '', now: () => DEC_18, onAnswer: (line) => { seen.push(line); }, store: { findJob: async () => null, kit: async () => null } };
  return (await answerForm(env, { url: 'https://example.com/j', fields, page_text: 'x' }, client)).answers;
};
const field = { field: 'start', label: 'Your earliest start date', type: 'text', required: true };

test('the owner\'s case: a start date from the saved notice period is typed, not held for the person to confirm', async () => {
  const got = await ask([field], [{ field: 'start', value: '2027-01-31', confidence: 'high', note: '', category: 'normal', use: 'fill', fact: 'start_date', link_box: 'none' }],
    [{ field: 'start', kind: 'date', notice: true, amount: 3, unit: 'month', month_end: false }]);
  assert.deepEqual([got[0].value, got[0].use], ['2027-03-19', 'fill']);
});

test('positive control: a date the AI worked out with no notice listed is still only proposed (never invented), so the person answers it once', async () => {
  const got = await ask([field], [{ field: 'start', value: '2027-01-31', confidence: 'high', note: '', category: 'normal', use: 'fill', fact: 'start_date', link_box: 'none' }], []);
  assert.equal(got[0].use, 'propose');
});

// QA on 0.9.65 (owner's report, 18 Dec 2026, #06): "Your earliest start date" was offered as 1 November 2026, a saved date already past, with a Use button. The AI now lists every
// start question in start_asks with the date its answer names (notice false when no notice is saved); the code compares that date with today, never a word in the question.
const SAVED_DATE = { field: 'start', kind: 'date', notice: false, amount: 0, unit: '', month_end: false };
const answered = (value, use = 'fill') => [{ field: 'start', value, confidence: 'high', note: '', category: 'normal', use, fact: 'start_date', link_box: 'none' }];

test('a saved start date already past is never typed or offered: the field is left for the person, and the log names it expired', async () => {
  const seen = [];
  const got = await ask([field], answered('1 November 2026'), [{ ...SAVED_DATE, date: '2026-11-01' }], '# Alex\nEarliest start: 1 November 2026', seen);
  assert.deepEqual(got.filter((a) => a.field === 'start'), [], 'no value and no proposal with Use: the form asks the person again');
  assert.deepEqual(seen[0].expiredStarts, ['start']);
});

test('a saved start date still ahead is typed as saved; today counts as ahead', async () => {
  assert.deepEqual((await ask([field], answered('1 March 2027'), [{ ...SAVED_DATE, date: '2027-03-01' }]))[0].value, '1 March 2027');
  assert.equal((await ask([field], answered('18 December 2026'), [{ ...SAVED_DATE, date: '2026-12-18' }]))[0].value, '18 December 2026');
});

test('a start answer that names no date ("immediately") is left as the AI gave it; a notice still wins over a past date', async () => {
  assert.deepEqual((await ask([field], answered('Immediately'), [{ ...SAVED_DATE, date: '' }]))[0].value, 'Immediately');
  const got = await ask([field], answered('2026-11-01'), [{ field: 'start', kind: 'date', notice: true, amount: 3, unit: 'month', month_end: false, date: '2026-11-01' }]);
  assert.deepEqual([got[0].value, got[0].use], ['2027-03-19', 'fill']);
});

test('availability in general, or notice and start together, gets both: the saved notice and the date the code counts', async () => {
  const both = { field: 'both', label: 'What is your current availability, and what is your earliest possible start date?', type: 'text', required: true };
  const read = { field: 'both', kind: 'both', notice: true, amount: 2, unit: 'month', month_end: false, date: '' }, says = (value) => [{ ...answered(value)[0], field: 'both', declares: 'none' }];
  const one = async (value, ask1) => (await ask([both], says(value), [{ ...read, ...ask1 }], 'Notice period: 2 months'))[0];
  const got = await one('Kündigungsfrist 2 Monate, frühestens ab {date}.');
  assert.deepEqual([got.value, got.use], ['Kündigungsfrist 2 Monate, frühestens ab 2027-02-19.', 'fill']);
  assert.equal((await one('2 months, so from 1 March 2027')).value, '', 'a date of the AI\'s own is never typed');
  assert.equal((await one('2 months, from {date}', { amount: 40 })).value, '', 'a notice the code cannot count');
  assert.equal((await one('From {date}', { notice: false, amount: 0, unit: '' })).value, '', 'no notice saved');
});

test('no notice at all: a date box gets the next working day, a sentence says "immediately" with no date', async () => {
  const none = { amount: 0, unit: 'day', month_end: false };
  assert.equal(startFromNotice(none, { now: DEC_18 }), '2026-12-21', '18 Dec 2026 is a Friday');
  assert.equal(startFromNotice(none, { now: Date.parse('2026-12-21T12:00:00Z') }), '2026-12-22');
  const box = { field: 'both', label: 'What is your availability?', type: 'text', required: true }, read = { field: 'both', kind: 'both', notice: true, ...none, date: '' };
  const one = async (value) => (await ask([box], [{ ...answered(value)[0], field: 'both', declares: 'none' }], [read], 'Notice period: none, available immediately'))[0];
  assert.deepEqual([(await one('I can start immediately.')).value, (await one('I can start immediately.')).use], ['I can start immediately.', 'fill']);
  assert.equal((await one('I can start on 19 December.')).value, '', 'a date of the AI\'s own is never typed');
});

test('notice duration stays a duration, while ambiguous availability waits for the person', async () => {
  const notice = { field: 'notice', label: 'What is your notice period?', type: 'text', required: true };
  const ambiguous = { field: 'ambiguous', label: 'Notice period / earliest start', type: 'text', required: true };
  const saved = { notice: true, amount: 1, unit: 'month', month_end: true, date: '' };
  const [answer] = answered('1 month, ending at month-end');
  const got = await ask([notice, ambiguous], [
    { ...answer, field: notice.field, fact: 'notice_period', declares: 'none' },
    { ...answer, field: ambiguous.field, value: '2027-02-01' },
  ], [
    { ...saved, field: notice.field, kind: 'duration' },
    { ...saved, field: ambiguous.field, kind: 'unclear', date: '2027-02-01' },
  ], 'Notice period: 1 month, ending at month-end');
  assert.deepEqual(got.map(({ field, value, use }) => [field, value, use]), [
    ['notice', '1 month, ending at month-end', 'fill'],
    ['ambiguous', '', 'kind'],
  ]);
});
