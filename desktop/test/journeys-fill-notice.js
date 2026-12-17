// The "Form filled" notice through the app's real path: the panel's report (lib/review.js report), then the fill's end (lib/fill-notice.js), as the owner's 16 Dec log had them.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../lib/review.js';
import {fillNotice, noticeName, stateSoon, watchReview} from '../lib/fill-notice.js';
import '../i18n/server-notices.js';
import {setLocale, t} from '../i18n/index.js';

watchReview(review);

const session = {id: 'journey-notice', url: 'https://jobs.example.test/apply/1', title: 'Backend Engineer', company: 'Fabrikam', startedAt: '2026-12-16T18:49:00Z', kind: 'form'};
// The panel reports, then the extension's fill-done arrives: the notice reads the panel's count.
async function endOfFill(payload, event) {
  review._reset();
  setLocale('en');
  const soon = stateSoon(session.id, 1000);
  review.report([session], {url: session.url, session: session.id, tab: 7, ...payload});
  return fillNotice({event, state: await soon, session, name: noticeName(null, session)});
}

test('scenario: a sign-in page before the form: "Sign in to continue", never "Form filled" (16 Dec 2026)', async () => {
  const notice = await endOfFill({role: 'account', total: 2, left: 1, missing: ['Password']}, {filled: 1, left: 1});
  assert.deepEqual([notice.title, notice.tone], [t('serverNotice.fillSigninTitle'), 'warn']);
  assert.match(notice.body, /^Backend Engineer · Fabrikam: /, 'the session names the job, never "this job"');
});

test('scenario: the robot check left on a 17-field form: named, with the panel\'s 16 of 17, not the tally\'s 25 (16 Dec 2026)', async () => {
  const notice = await endOfFill({total: 17, left: 1, missing: ['Confirm you are not a robot']}, {filled: 25, left: 0});
  assert.equal(notice.title, t('serverNotice.fillLeftTitle'));
  assert.equal(notice.body, 'Backend Engineer · Fabrikam: 1 left: Confirm you are not a robot. Required filled: 16 of 17.');
});

test('scenario: the Applying count and the notice agree: 7 of 12, 5 left (16 Dec 2026)', async () => {
  const notice = await endOfFill({total: 12, left: 5, missing: ['Work permit', 'Notice period', 'Salary', 'Start date', 'Why us']}, {filled: 5, left: 6});
  assert.match(notice.body, /5 left: Work permit, Notice period \+3 more\. Required filled: 7 of 12\./);
});

test('scenario: nothing filled and no report: "Could not fill", never a success (16 Dec 2026)', async () => {
  review._reset();
  const notice = fillNotice({event: {filled: 0, left: 0}, state: await stateSoon(session.id, 10), session, name: noticeName(null, session)});
  assert.deepEqual([notice.title, notice.tone], [t('serverNotice.fillNoneTitle'), 'warn']);
});

test('scenario: no report since the fill ended: the old counts are not used, the tally words it (Claude review, #4834)', async () => {
  review._reset(); setLocale('en');
  review.report([session], {url: session.url, session: session.id, tab: 7, total: 12, left: 9, missing: ['A']});   // a report from mid-fill
  await new Promise(resolve => setTimeout(resolve, 5));
  const notice = fillNotice({event: {filled: 12, left: 0}, state: await stateSoon(session.id, 20), session, name: noticeName(null, session)});
  assert.equal(notice.title, t('serverNotice.fillDoneTitle'), 'a mid-fill "9 left" must not word a finished fill');
});

test('scenario: an unchanged report after the fill ended is current: its counts word the notice', async () => {
  review._reset(); setLocale('en');
  const payload = {url: session.url, session: session.id, tab: 7, total: 17, left: 1, missing: ['Confirm you are not a robot']};
  review.report([session], payload);
  const soon = stateSoon(session.id, 50);
  review.report([session], payload);   // the same state again: no listener call, but a report
  const notice = fillNotice({event: {filled: 25, left: 0}, state: await soon, session, name: noticeName(null, session)});
  assert.match(notice.body, /1 left: Confirm you are not a robot/);
});

test('scenario: an account page reported mid-fill, then the form filled with no new report: not "sign in" (Claude review, #4834)', async () => {
  review._reset(); setLocale('en');
  review.report([session], {url: session.url, session: session.id, tab: 7, role: 'account', total: 2, left: 1, missing: ['Password']});
  await new Promise(resolve => setTimeout(resolve, 5));
  const notice = fillNotice({event: {filled: 9, left: 0}, state: await stateSoon(session.id, 20), session, name: noticeName(null, session)});
  assert.equal(notice.title, t('serverNotice.fillDoneTitle'));
});
