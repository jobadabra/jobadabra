// What the one daily message says (lib/daily-parts.js): the order of the approved picture, each thing in one part only, words in seven languages, no address in a key. Fictional jobs.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {assertCatalogs} from '../../../../app-core/test/catalog-parity.js';
import {botMessage} from '../../../lib/daily-message.js';
import {dailyParts, jobId, questionsOf} from '../../../lib/daily-parts.js';

const LOCALES = ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru'];
const job = (n, extra = {}) => ({url: `https://jobs.example.test/${n}`, title: `Nurse ${n}`, company: `Demo ${n}`, ...extra});
const form = n => ({session: {id: `form-${n}`, ...job(n)}});
const asks = (n, ...labels) => ({job: job(n), read: {match: {missing: labels.map(label => ({kind: 'answer', label}))}}});
const none = {unsure: [], submit: [], auto: [], needs: [], waiting: []};
const PERMIT = 'Do you have a Swiss work permit?', PAGE = '11111111-2222-3333-4444-555555555555';
const ALL = {groups: {...none, submit: [form(1), form(2), form(3)], needs: [asks(4, PERMIT), asks(5, PERMIT), {job: job(6), read: {captcha: true}}]},
  focus: [{kind: 'reply', page_id: PAGE, company: 'Demo Pflege', waited: {at: '2026-12-11T12:00:00+00:00'}}, {kind: 'prepare', page_id: PAGE, company: 'Not a reply'}], tailored: [job(7), job(8)], matches: [job(9, {fit: 70}), job(10, {fit: 91})], sent: ['a', 'b']};
const OPEN = 'https://www.jobadabra.top/open?view=jobs', BARE = PAGE.replace(/-/g, '');
const part = (parts, id) => parts.find(each => each.id === id);

test('everything that waits, in the order of the picture, with the first button for the main one', () => {
  const parts = dailyParts(ALL);
  assert.deepEqual(parts.map(each => each.id), ['forms', 'questions', 'reply', 'needs', 'tailored', 'matches', 'sent']);
  assert.equal(parts.slice(0, 3).map(each => each.short).join(', '), '3 ready to send, 1 question, 1 reply waiting');   // owner, 15 Dec 2026: the subject reads "Jobadabra · 1 reply waiting, 38 ready to send"
  assert.deepEqual(part(parts, 'forms').lines, ['Nurse 1 · Demo 1, Nurse 2 · Demo 2 and 1 more']);
  assert.equal(parts[0].button.text, 'Review the 3 forms');
  assert.equal(part(parts, 'questions').title, 'Question that holds back 2 jobs');
  assert.deepEqual(part(parts, 'questions').lines, [PERMIT]);
  assert.deepEqual(part(parts, 'reply').lines, [{text: 'Demo Pflege', chip: 'Reply received', sub: 'Waiting since Friday, December 11', when: 'Waiting since Friday, December 11', see: {text: 'See it', url: `${OPEN}&item=${BARE}`}, press: {page: BARE, who: 'Demo Pflege', kinds: ['done', 'drop']}}]);
  assert.deepEqual(part(parts, 'matches').lines[0], {text: 'Nurse 10', sub: 'Demo 10', fit: 91, url: `${OPEN}&item=${jobId('https://jobs.example.test/10')}`});
  assert.equal(part(parts, 'sent').title, 'Done for you: 2 applications sent.');
});

// Owner, 14 Dec 2026: "the mail now is very disorganized" · "I have no clue about what that job is about" · "It should have a button to correct this or dismiss this".
const ID = n => String(n).repeat(32);
const MAIL = {focus: [
  {kind: 'which_job', event_id: ID(1), who: 'Studio Partner', event_kind: 'Interview scheduled', interview_at: '2026-12-15T15:00:00+01:00', said: 'Calendar invitation: audit', subject: 'Invitation: audit'},
  {kind: 'details', page_id: ID(2), company: 'Harbour Agency', job: 'Reply from Harbour Agency', interview_at: '2026-12-16T09:00:00+01:00', said: 'Intro call', from_mail: true},
  {kind: 'reply', page_id: ID(2), company: 'Harbour Agency', from_mail: true},   // the same invitation, which Focus also counts as an answer to give
  {kind: 'reply', page_id: ID(3), company: 'Birch Bank', job: 'Nurse', from_mail: true, waited: {at: '2026-12-09T12:00:00+00:00', note: 'asks for your CV'}}],
mail: [{event_id: ID(4), page_id: ID(5), kind: 'Confirmation received', company: 'Maple Health', job: 'Night Nurse', note: 'Application confirmation'}, {event_id: ID(6), page_id: ID(3), kind: 'Offer', company: 'Birch Bank'},
  {event_id: ID(7), page_id: ID(2), kind: 'Interview scheduled'}, {event_id: ID(8), page_id: ID(9), kind: 'Reply received', company: 'Answered already'}]};
test('an e-mail is one line with its status, its reason and its buttons; questions first; a job is said once', () => {
  const parts = dailyParts({groups: none, ...MAIL});
  assert.deepEqual(parts.map(each => [each.id, each.n, each.short]), [['which', 2, '2 questions'], ['reply', 1, '1 reply waiting'], ['updates', 1, '1 job e-mail']]);
  const [asked, named] = parts[0].lines;
  assert.equal(parts[0].title, 'Which job is this for?');
  assert.deepEqual({...asked, chip: ''}, {text: 'Studio Partner', chip: '', sub: 'Calendar invitation: audit', see: {text: 'Answer', url: `${OPEN}&item=${ID(1)}`}, press: {page: ID(1), who: 'Studio Partner', kinds: ['not', 'hide']}});
  assert.match(asked.chip, /^Interview scheduled · Tue,? Dec 15/);
  assert.deepEqual([named.text, named.sub, named.press], ['Reply from Harbour Agency', 'Intro call', {page: ID(2), who: 'Harbour Agency', kinds: ['not', 'hide']}]);
  assert.equal(parts[0].button.url, `${OPEN}&item=${ID(1)}`, 'the main button opens the first question, not the list of jobs');
  assert.deepEqual(parts[1].lines[0], {text: 'Birch Bank · Nurse', chip: 'Reply received', sub: 'Waiting since Wednesday, December 9 · asks for your CV', when: 'Waiting since Wednesday, December 9', see: {text: 'See it', url: `${OPEN}&item=${ID(3)}`}, press: {page: ID(3), who: 'Birch Bank', kinds: ['done', 'not', 'drop']}});
  assert.deepEqual(parts[2].lines, [{text: 'Maple Health · Night Nurse', chip: 'Application received', sub: 'Application confirmation', see: {text: 'See it', url: `${OPEN}&item=${ID(4)}`}, press: {page: ID(4), who: 'Maple Health', kinds: ['not', 'hide']}}]);
  const both = dailyParts({...ALL, ...MAIL}).map(each => each.short);
  assert.ok(both.includes('2 questions') && both.includes('1 form question'), 'two kinds of question never read the same');
});

test('an e-mail from a company with no application says so', () => {
  const [asked] = dailyParts({groups: none, focus: [{kind: 'which_job', event_id: ID(1), who: 'Tour Guide', said: 'The role was closed', none_at: 'Tour Guide', event_kind: 'Rejected'}]});
  assert.equal(asked.lines[0].sub, 'The role was closed · No Tour Guide application found.');
});

test('the five best matches are listed with their fit, then "See all"', () => {
  const [matches] = dailyParts({groups: none, matches: Array.from({length: 141}, (_, n) => job(n, {fit: n % 78}))});
  assert.equal(matches.lines[0].fit, 77);
  assert.equal(matches.lines.length, 5);
  assert.ok(matches.lines.every((each, i, all) => !i || all[i - 1].fit >= each.fit));
  assert.deepEqual(matches.more, {text: 'See all 141', url: OPEN});
  assert.equal(dailyParts({groups: none, matches: [job(1), job(2)]})[0].more, undefined);
});

test('a Submit the site did not confirm comes first', () => {
  const parts = dailyParts({...ALL, unread: [job(21), job(22)], groups: {...ALL.groups, unsure: [form(20)]}});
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
  assert.deepEqual(reply.lines[1], {text: 'A recruiter', chip: 'Reply received'});
});

test('keys are short hashes: the same thing keeps its key, and no address or name is in one', () => {
  const keys = dailyParts(ALL).flatMap(each => each.keys);
  assert.deepEqual(dailyParts(ALL).flatMap(each => each.keys), keys);
  assert.equal(new Set(keys).size, keys.length);
  for (const key of keys) assert.match(key, /^[a-z]:[0-9a-f]{10}$/);
});

// Bug D12 (owner, 21 Dec 2026, both pictures shown: "Yes, as shown (Recommended)"): the forms given up were named in the app only.
test('forms that could not be read: each job named on its own line, once, with the way to apply; the count is the whole number', () => {
  const [one, ...others] = dailyParts({groups: none, unread: [job(1)]});
  assert.deepEqual(others, []);
  assert.deepEqual({...one, keys: one.keys.length}, {id: 'unread', row: 'app-needs-you', n: 1, short: '1 form could not be read', title: 'Job to apply to yourself', lines: ['Nurse 1 · Demo 1'], keys: 1, once: true,
    button: {text: 'Open the job', url: `${OPEN}&item=${jobId(job(1).url)}`}});
  const many = part(dailyParts({...ALL, unread: [job(11), job(12), job(13), job(14)]}), 'unread');
  assert.deepEqual([many.n, many.short, many.title, many.lines, many.button], [4, '4 forms could not be read', 'Jobs to apply to yourself', ['Nurse 11 · Demo 11', 'Nurse 12 · Demo 12', 'Nurse 13 · Demo 13'], {text: 'Open the jobs', url: OPEN}]);
  const {text, reply_markup} = botMessage(dailyParts({groups: none, unread: [job(1), job(2)]}));
  assert.match(text, /• <a href="[^"]+">2 forms could not be read<\/a>: Nurse 1 · Demo 1, Nurse 2 · Demo 2$/);
  assert.equal(reply_markup.inline_keyboard[0][0].text, 'Open the jobs');
});

test('a job that already waits for the person in another part is not also a form that could not be read', () => {
  const groups = {...none, needs: [asks(4, PERMIT), {job: job(6), read: {captcha: true}}]};
  assert.deepEqual(part(dailyParts({groups, unread: [job(4), job(6), job(7)]}), 'unread').lines, ['Nurse 7 · Demo 7']);
});

test('seven languages, every plural; each part fits what the site takes and opens our own site only', async () => {
  await assertCatalogs(LOCALES, locale => import(`../../../i18n/catalogs/daily-message/${locale}.js`));
  for (const locale of LOCALES) {
    for (const each of [...dailyParts({...ALL, ...MAIL, locale, unread: [job(21), job(22)], groups: {...ALL.groups, unsure: [form(20)]}}), ...dailyParts({locale, groups: none, few: {run: 'r', count: 2}, unread: [job(21)]})]) {
      assert.ok(each.title.length <= 120 && each.short.length <= 60 && (each.button?.text.length ?? 0) <= 60, `${locale} ${each.id}`);
      assert.ok(!/\{\w+\}/.test(JSON.stringify(each.lines) + each.title + each.short + (each.button?.text || '')), `${locale} ${each.id}: a placeholder is left`);
      for (const url of [each.button?.url, each.more?.url, ...each.lines.flatMap(line => [line.url, line.see?.url])].filter(Boolean)) assert.match(url, /^https:\/\/www\.jobadabra\.top\/open\?view=(sessions|jobs)$|\?view=jobs&item=(?:[0-9a-f]{16}|[0-9a-f]{32})$/);
      for (const line of each.lines) assert.ok((line.text ?? line).length <= 240 && (line.chip || '').length <= 60 && (line.sub || '').length <= 160 && (line.see?.text || '').length <= 60, `${locale} ${each.id}`);
      assert.ok(each.lines.length <= 5 && (!each.more || each.more.text.length <= 60));
    }
  }
});
