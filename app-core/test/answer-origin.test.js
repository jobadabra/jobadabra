// Guard: data — a server run counts the required answers with no saved fact behind them; a wrong word would hide an unbacked answer. The count cannot decide a server Send while any is "not_asked": those are read by hand.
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
  assert.deepEqual(got.origins, { home: 'line', invented: 'quote_not_found', bare: 'not_asked', permit: 'work_table', why: 'written', agree: 'setting', gender: 'demographic', mine: 'person', kit: 'kit', before: 'history' });
  assert.deepEqual(originsOf(answers, { fields: [field('optional', false)], lines: LINES }), {});
});

test('"none" only where a saved line was asked for; a quote that is not saved is named for every question', () => {
  const answers = [
    answer('notice', {}), answer('public', { declares: 'person' }), answer('here', { declares: 'worked_here' }), answer('said', { declares: 'stated' }),
    answer('home', { value: 'Yes', category: 'knockout', fact: 'home_location', use: 'fill' }), answer('city', { value: 'Zurich', category: 'knockout', fact: 'home_location', use: 'fill' }),
    answer('start', { computed: 'notice' }),
    ...['email', 'letter', 'terms', 'job', 'past', 'who'].map((name, i) => answer(name, { source: 'Has led a team of twelve people', category: ['contact', 'written', 'consent', 'normal', 'normal', 'demographic'][i], fact: ['none', 'none', 'none', 'job_source', 'employment_history', 'none'][i] })),
  ];
  const fields = answers.map((a) => ({ ...field(a.field), ...(a.field === 'home' ? { options: ['Yes', 'No'] } : {}) }));
  assert.deepEqual(originsOf(answers, { fields, lines: LINES }).origins, { notice: 'not_asked', public: 'none', here: 'none', said: 'none', home: 'none', city: 'not_asked', start: 'notice_date',
    email: 'quote_not_found', letter: 'quote_not_found', terms: 'quote_not_found', job: 'quote_not_found', past: 'quote_not_found', who: 'quote_not_found' });
});
