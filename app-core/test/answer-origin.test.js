// Guard: data — the count of required answers with no saved fact behind them decides whether a server Send may ever be switched on; a wrong word would hide an unbacked answer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { originsOf } from '../src/answer-origin.js';

const LINES = ['Lives in Zurich, Switzerland.', 'Notice period: 3 months'];
const field = (name, required = true) => ({ field: name, required });
const answer = (name, over) => ({ field: name, value: 'x', category: 'normal', source: '', fact: 'none', ...over });

test('each required answer is named by where it came from; an unbacked one says so', () => {
  const answers = [
    answer('home', { source: 'Lives in Zurich, Switzerland.' }), answer('invented', { source: 'Has led a team of twelve people' }), answer('bare', {}),
    answer('permit', { computed: 'work_table' }), answer('why', { category: 'written' }), answer('agree', { category: 'consent' }), answer('gender', { category: 'demographic' }),
    answer('mine', { source: 'Start date: from March' }), answer('kit', { source: 'Salary expectation: open' }), answer('before', { fact: 'employment_history' }),
    answer('optional', {}), answer('empty', { value: '' }),
  ];
  const fields = [...answers.filter((a) => a.field !== 'optional').map((a) => field(a.field)), field('optional', false)];
  const got = originsOf(answers, { fields, lines: LINES, mine: [{ question: 'Start date', answer: 'from March' }], kit: { answers: [{ question: 'Salary expectation', answer: 'open' }] } });
  assert.deepEqual(got.origins, { home: 'line', invented: 'quote_not_found', bare: 'none', permit: 'work_table', why: 'written', agree: 'setting', gender: 'demographic', mine: 'person', kit: 'kit', before: 'history' });
  assert.deepEqual(originsOf(answers, { fields: [field('optional', false)], lines: LINES }), {});
});
