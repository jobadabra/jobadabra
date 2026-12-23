// A230: a drafted answer naming a start date that has passed is never typed from the kit; an older kit's numbers are read again and never replaced by a new number on their own.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerRoute } from '../src/answer-route.js';
import { recheckKept, settleKept } from '../src/kept-recheck.js';
import { markOld, oldKitValues, settleOld } from '../src/kit-dates.js';

const now = Date.parse('2026-12-23T10:00:00Z');
const AVAILABLE = "1 month's notice, earliest start date 1st of November 2026";
const kit = (...answers) => ({ answers: answers.map(([field, answer, start_date]) => ({ field, answer, ...(start_date === undefined ? {} : { start_date }) })) });

test('A230: a new kit marks only a start date that has passed', () => {
  const marked = markOld(kit(['a', AVAILABLE, '2026-11-01'], ['b', 'From 1 March 2027', '2027-03-01'], ['c', '9 years', '']).answers, { now });
  assert.deepEqual(marked.map((each) => !!each.old), [true, false, false]);
});

test('A230: a kit written before start_date marks only an answer holding a year or a date, so numbers that are no date are still typed', () => {
  const marked = markOld(kit(['a', AVAILABLE], ['b', 'From 1.11.26'], ['c', '+41 79 000 00 00'], ['d', '9'], ['e', '30 days'], ['f', 'CHF 130000'], ['g', 'Acme']).answers, { now });
  assert.deepEqual(marked.map((each) => !!each.old), [true, true, false, false, false, false, false]);
});

test("A230: an old kit's dated answer that is still right comes back unchanged; another value is only proposed, never typed", () => {
  const old = kit(['degree', 'Graduated 2019'], ['start', AVAILABLE], ['years', '9']);
  const said = (field, value, more) => ({ field, value, use: 'fill', ...more });
  const same = [said('degree', 'Graduated 2019'), said('start', '2027-01-24', { computed: 'notice' }), said('years', '12')];
  assert.deepEqual(settleOld(same, old, { now }), same);
  assert.deepEqual(settleOld([said('degree', 'Graduated 2021'), said('start', '')], old, { now }).map((a) => a.use), ['propose', 'fill']);
});

test('A230: a restored form never brings back a value the kit marks old, and with no AI it is only proposed', () => {
  const old = oldKitValues(kit(['start', AVAILABLE, '2026-11-01'], ['name', 'Alex', '']), { now });
  const kept = () => ({ answers: [{ field: 'start', value: AVAILABLE, use: 'fill' }, { field: 'name', value: 'Alex', use: 'fill' }, { field: 'note', value: AVAILABLE, use: 'fill', mine: true }], rest: [] });
  const fields = [{ field: 'start', label: 'Availability', type: 'text' }, { field: 'name', label: 'Name', type: 'text' }, { field: 'note', label: 'Note', type: 'text' }];
  const asked = recheckKept(kept(), fields, true, old);
  assert.deepEqual([asked.rest.map((f) => f.field), asked.answers.map((a) => a.field)], [['start'], ['name', 'note']]);
  assert.deepEqual(settleKept(asked, [{ field: 'start', value: '', expired: true, use: 'propose' }]).answers.map((a) => a.value), ['']);
  assert.equal(recheckKept(kept(), fields, false, old).answers.find((a) => a.field === 'start').use, 'propose');
});

test('A230: a restored form, through the answer route: an old kit\'s past date does not come back, a value the person typed stays', async () => {
  const TYPED = 'From 1 November 2026, as agreed';
  const kitOf = { answers: [{ field: 'start', answer: AVAILABLE }, { field: 'note', answer: TYPED }] };   // a kit from before start_date
  const env = {
    nightAnswers: () => ({ answers: [{ field: 'start', value: AVAILABLE, use: 'fill' }, { field: 'note', value: TYPED, use: 'fill', mine: true }], rest: [] }),
    now: () => now,
  };
  const asked = [];
  const reply = await answerRoute(env, { url: 'https://jobs.example.test/1', fields: [{ field: 'start', label: 'Availability', type: 'text' }, { field: 'note', label: 'Note', type: 'text' }] }, {
    answerContext: async () => ({ kit: kitOf }),
    answerForm: async (_env, { fields }) => { asked.push(...fields.map((f) => f.field)); return { answers: [{ field: 'start', value: '', expired: true, use: 'propose', category: 'normal' }] }; },   // what applyStart makes of a passed date
    json: (body) => body, clientFor: () => ({}),
  });
  assert.deepEqual(asked, ['start']);
  assert.deepEqual(Object.fromEntries(reply.answers.map((a) => [a.field, a.value])), { note: TYPED, start: '' });
});
