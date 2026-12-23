// "Why?" on a sent answer: each source the record can name has its own reason and words in every language; an unknown source, or another answer than the one sent, says nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {answerChainsFor} from '../../../lib/answer-chain.js';
import {whyOf, whysFor} from '../../../lib/answer-why.js';

const field = (won, over = {}) => ({question: 'Q', outcome: 'filled', wrote: 'A', kept: 'A', won, ...over});
const code = (won, over) => whyOf(field(won, over))?.code;
const CASES = [
  ['whyYou', {place: 'you'}], ['whyYou', {place: 'you, from Jobadabra'}], ['whyDetails', {place: 'your details'}], ['whyDetails', {place: 'your details (phone prefix)'}], ['whyCv', {place: 'your CV'}],
  ['whyEarlier', {place: 'the earlier fill'}], ['whyDecline', {place: 'standard answer (demographics)'}],
  ['whyKitLine', {place: 'kit', fact: 'notice_period', quote: 'Notice: 2 months'}], ['whyKitNone', {place: 'kit', fact: 'none'}], ['whyKit', {place: 'kit'}],
  ['whyAiLine', {place: 'AI', quote: 'Notice: 2 months'}], ['whyAiNone', {place: 'AI', fact: 'none'}], ['whyAi', {place: 'AI', note: 'it read: Profile, CV'}],
  ['whyPermit', {place: 'kit', note: 'set by the work permit rules, not by the AI'}], ['whyPermit', {place: 'AI', note: 'worked out by the app: work_table'}], ['whyWorkedOut', {place: 'AI', note: 'worked out by the app: notice'}]];

test('each source has its own reason; the line it rests on comes with it', () => {
  for (const [want, won] of CASES) assert.equal(code(won), want, JSON.stringify(won));
  assert.equal(whyOf(field({place: 'AI', quote: 'Notice: 2 months'})).line, 'Notice: 2 months');
});

test('an answer the person changed is theirs, with what we had filled; one they cleared has no reason', () => {
  assert.deepEqual(whyOf(field({place: 'your details'}, {corrected: {value: 'B'}})), {question: 'Q', answer: 'B', code: 'whyYouDetails', had: 'A'});
  assert.equal(code({place: 'kit'}, {corrected: {value: 'B'}}), 'whyYouHad');
  assert.equal(whyOf(field({place: 'kit'}, {corrected: {value: ''}})), null);
});

test('no reason is made up: an unknown source, a consent, an empty box and a secret with no value say nothing', () => {
  for (const won of [null, {place: 'something new'}, {place: 'your consent setting'}]) assert.equal(whyOf(field(won)), null);
  assert.equal(whyOf(field({place: 'your details'}, {outcome: 'left'})), null);
  assert.equal(whyOf(field({place: 'your details'}, {wrote: '', kept: ''})), null);
});

test('read from the job\'s own record; no record, no reasons', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'answer-why-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const storage = {path: name => path.join(dir, name)}, job = 'https://jobs.example.com/acme/1';
  assert.deepEqual(whysFor(storage, job), []);
  answerChainsFor(storage).note(job, [field({place: 'your details', result: 'found', value: 'A'}, {looked: []})]);
  assert.deepEqual(whysFor(storage, job), [{question: 'Q', answer: 'A', code: 'whyDetails'}]);
  assert.deepEqual(whysFor(storage, 'https://jobs.example.com/acme/2'), []);
});

test('every reason has words in every language, with its places filled', async () => {
  for (const locale of ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru']) {
    const source = fs.readFileSync(new URL(`../../../i18n/catalogs/helpers/${locale}.js`, import.meta.url), 'utf8');
    for (const key of ['why', 'whyYouDetails', 'whyYouHad', ...CASES.map(([want]) => want)]) {
      const line = source.split('\n').find(each => each.startsWith(`  "${key}": `));
      assert.ok(line, `${locale}: ${key}`);
      assert.equal(line.includes('{line}'), key.endsWith('Line'), `${locale}: ${key}`);
      assert.equal(line.includes('{had}'), ['whyYouDetails', 'whyYouHad'].includes(key), `${locale}: ${key}`);
    }
  }
});
