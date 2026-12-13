// What the one daily message says (lib/daily-parts.js): the order of the approved picture, each thing in one part only, words in seven languages, no address in a key. Fictional jobs.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {assertCatalogs} from '../../../../app-core/test/catalog-parity.js';
import {dailyParts, questionsOf} from '../../../lib/daily-parts.js';

const LOCALES = ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru'];
const job = (n, extra = {}) => ({url: `https://jobs.example.test/${n}`, title: `Nurse ${n}`, company: `Demo ${n}`, ...extra});
const form = n => ({session: {id: `form-${n}`, ...job(n)}});
const asks = (n, ...labels) => ({job: job(n), read: {match: {missing: labels.map(label => ({kind: 'answer', label}))}}});
const none = {unsure: [], submit: [], auto: [], needs: [], waiting: []};
const PERMIT = 'Do you have a Swiss work permit?', PAGE = '11111111-2222-3333-4444-555555555555';
const ALL = {groups: {...none, submit: [form(1), form(2), form(3)], needs: [asks(4, PERMIT), asks(5, PERMIT), {job: job(6), read: {captcha: true}}]},
  focus: [{kind: 'reply', page_id: PAGE, company: 'Demo Pflege', waited: {at: '2026-12-11T12:00:00+00:00'}}, {kind: 'prepare', page_id: PAGE, company: 'Not a reply'}], tailored: [job(7), job(8)], matches: [job(9, {fit: 70}), job(10, {fit: 91})], sent: ['a', 'b']};
const part = (parts, id) => parts.find(each => each.id === id);

test('everything that waits, in the order of the picture, with the first button for the main one', () => {
  const parts = dailyParts(ALL);
  assert.deepEqual(parts.map(each => each.id), ['forms', 'questions', 'reply', 'needs', 'tailored', 'matches', 'sent']);
  assert.equal(parts.slice(0, 3).map(each => each.short).join(', '), '3 forms to send, 1 question, 1 reply');
  assert.deepEqual(part(parts, 'forms').lines, ['Nurse 1 · Demo 1, Nurse 2 · Demo 2 and 1 more']);
  assert.equal(parts[0].button.text, 'Review the 3 forms');
  assert.equal(part(parts, 'questions').title, 'Question that holds back 2 jobs');
  assert.deepEqual(part(parts, 'questions').lines, [PERMIT]);
  assert.deepEqual(part(parts, 'reply').lines, [{text: 'Demo Pflege · Friday, December 11', press: {page: PAGE.replace(/-/g, ''), who: 'Demo Pflege', kinds: ['done', 'drop']}}]);
  assert.deepEqual(part(parts, 'matches').lines, ['Best: Nurse 10 · Demo 10, fit 91']);
  assert.equal(part(parts, 'sent').title, 'Done for you: 2 applications sent.');
});

test('a Submit the site did not confirm comes first', () => {
  const parts = dailyParts({...ALL, groups: {...ALL.groups, unsure: [form(20)]}});
  assert.deepEqual([parts[0].id, parts[0].title, parts[0].button.text], ['unsure', 'Application that may have been sent: check it', 'Check what happened']);
});

test('a job its question holds back is not told twice, and nothing waiting says nothing', () => {
  assert.deepEqual(part(dailyParts(ALL), 'needs').lines, ['Nurse 6 · Demo 6']);
  assert.deepEqual(dailyParts({groups: none}), []);
  assert.deepEqual(questionsOf([asks(1, 'Notice period?'), asks(2, PERMIT), asks(3, PERMIT), {session: {id: 'x', url: 'u'}}]).map(each => [each.label, each.urls.size]), [[PERMIT, 2], ['Notice period?', 1]]);
});

test('few new jobs is said only when there is no new match; an offer asks before it is dismissed; no id, no buttons', () => {
  const few = {run: 'r1', count: 1};
  assert.deepEqual(dailyParts({groups: none, few}).map(each => each.id), ['few']);
  assert.deepEqual(dailyParts({groups: none, few, matches: [job(1)]}).map(each => each.id), ['matches']);
  const [reply] = dailyParts({groups: none, focus: [{kind: 'offer', page_id: PAGE, company: 'A'}, {kind: 'reply', page_id: 'local-1'}]});
  assert.deepEqual(reply.lines[0].press.kinds, ['done', 'ask']);
  assert.deepEqual(reply.lines[1], {text: 'A recruiter'});
});

test('keys are short hashes: the same thing keeps its key, and no address or name is in one', () => {
  const keys = dailyParts(ALL).flatMap(each => each.keys);
  assert.deepEqual(dailyParts(ALL).flatMap(each => each.keys), keys);
  assert.equal(new Set(keys).size, keys.length);
  for (const key of keys) assert.match(key, /^[a-z]:[0-9a-f]{10}$/);
});

test('seven languages, every plural; each part fits what the site takes and opens our own site only', async () => {
  await assertCatalogs(LOCALES, locale => import(`../../../i18n/catalogs/daily-message/${locale}.js`));
  for (const locale of LOCALES) {
    for (const each of [...dailyParts({...ALL, locale, groups: {...ALL.groups, unsure: [form(20)]}}), ...dailyParts({locale, groups: none, few: {run: 'r', count: 2}})]) {
      assert.ok(each.title.length <= 120 && each.short.length <= 60 && (each.button?.text.length ?? 0) <= 60, `${locale} ${each.id}`);
      assert.ok(!/\{\w+\}/.test(JSON.stringify(each.lines) + each.title + each.short + (each.button?.text || '')), `${locale} ${each.id}: a placeholder is left`);
      if (each.button) assert.match(each.button.url, /^https:\/\/www\.jobadabra\.top\/open\?view=(sessions|jobs)$/);
    }
  }
});
