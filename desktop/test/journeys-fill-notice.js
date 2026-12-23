// The "Form filled" notice through the app's real path: the panel's report (lib/review.js report), then the fill's end (lib/fill-notice.js), as the owner's 16 Dec log had them.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../lib/review.js';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {controllerSpeaks, employerOf, fillNotice, noticeSession, saidBefore, stateSoon, watchReview} from '../lib/fill-notice.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {keep, list} from '../lib/notice-history.js';
import {t} from '../i18n/server-notices.js';
import {setLocale} from '../i18n/index.js';

watchReview(review);

const session = {id: 'journey-notice', url: 'https://jobs.example.test/apply/1', title: 'Backend Engineer', company: 'Fabrikam', startedAt: '2026-12-16T18:49:00Z', kind: 'form'};
// The panel reports, then the extension's fill-done arrives: the notice reads the panel's count.
async function endOfFill(payload, event) {
  review._reset();
  setLocale('en');
  const soon = stateSoon(session.id, 1000);
  review.report([session], {url: session.url, session: session.id, tab: 7, ...payload});
  return fillNotice({event, state: await soon, session, name: employerOf(null, session)});
}

test('scenario: a sign-in page before the form: "Sign in to continue", never "Form filled" (16 Dec 2026)', async () => {
  const notice = await endOfFill({role: 'account', total: 2, left: 1, missing: ['Password']}, {filled: 1, left: 1});
  assert.deepEqual([notice.title, notice.body, notice.step, notice.tone], ['Fabrikam: sign in to continue', '', 'Sign in', 'warn'], 'the employer, never "this job"');
});

test('scenario: the robot check left on a 17-field form: named, with the panel\'s 16 of 17, not the tally\'s 25 (16 Dec 2026)', async () => {
  const notice = await endOfFill({total: 17, left: 1, missing: ['Confirm you are not a robot']}, {filled: 25, left: 0});
  assert.equal(notice.title, 'Fabrikam: answers needed');
});

test('scenario: the Applying count and the notice agree: 7 of 12, 5 left (16 Dec 2026)', async () => {
  const notice = await endOfFill({total: 12, left: 5, missing: ['Work permit', 'Notice period', 'Salary', 'Start date', 'Why us']}, {filled: 5, left: 6});
  assert.equal(notice.title, 'Fabrikam: answers needed');
});

test('scenario: nothing filled and no report: "Could not fill", never a success (16 Dec 2026)', async () => {
  review._reset();
  const notice = fillNotice({event: {filled: 0, left: 0}, state: await stateSoon(session.id, 10), session, name: employerOf(null, session)});
  assert.deepEqual([notice.title, notice.tone], ['Fabrikam: could not fill the form', 'warn']);
});

test('scenario: no report since the fill ended: the old counts are not used, the tally words it (Claude review, #4834)', async () => {
  review._reset(); setLocale('en');
  review.report([session], {url: session.url, session: session.id, tab: 7, total: 12, left: 9, missing: ['A']});   // a report from mid-fill
  await new Promise(resolve => setTimeout(resolve, 5));
  const notice = fillNotice({event: {filled: 12, left: 0}, state: await stateSoon(session.id, 20), session, name: employerOf(null, session)});
  assert.equal(notice.title, 'Fabrikam: ready to send', 'a mid-fill "9 left" must not word a finished fill');
});

test('scenario: an unchanged report after the fill ended is current: its counts word the notice', async () => {
  review._reset(); setLocale('en');
  const payload = {url: session.url, session: session.id, tab: 7, total: 17, left: 1, missing: ['Confirm you are not a robot']};
  review.report([session], payload);
  const soon = stateSoon(session.id, 50);
  review.report([session], payload);   // the same state again: no listener call, but a report
  const notice = fillNotice({event: {filled: 25, left: 0}, state: await soon, session, name: employerOf(null, session)});
  assert.equal(notice.title, 'Fabrikam: answers needed');
});

test('scenario: an account page reported mid-fill, then the form filled with no new report: not "sign in" (Claude review, #4834)', async () => {
  review._reset(); setLocale('en');
  review.report([session], {url: session.url, session: session.id, tab: 7, role: 'account', total: 2, left: 1, missing: ['Password']});
  await new Promise(resolve => setTimeout(resolve, 5));
  const notice = fillNotice({event: {filled: 9, left: 0}, state: await stateSoon(session.id, 20), session, name: employerOf(null, session)});
  assert.equal(notice.title, 'Fabrikam: ready to send');
});

// Owner, 0.9.93 live, relayed by coordinator 27: "too much text in this toast notification". Two short lines: the employer and the count, then one link. The count is the drawer's one count (A98).
test('scenario: the "form filled" toast is the employer and the one count, no question texts, no tally (0.9.93)', async () => {
  const notice = await endOfFill({total: 14, left: 6, count: {total: 9, left: 2}, missing: ['Data Consent', 'Please tell us if you have been a Public Official in the last 5 years?']}, {filled: 8, left: 6});
  assert.deepEqual([notice.title, notice.body, notice.step], ['Fabrikam: answers needed', '', 'Answer']);
});

// A181 (coordinator 27, 22 Dec 2026, seen on 0.9.94: the toast said "6 left" while the drawers said 4). The drawer also counts what the live page shows empty, which the notice cannot see: no number.
test('scenario: A181, a finished fill with questions open names no number, whatever the panel counted', async () => {
  for (const state of [{total: 9, left: 3, count: {total: 8, left: 3}, missing: ['Visa', 'Notice period']}, {total: 14, left: 6, letterMissing: true, missing: ['Visa']}]) {
    const notice = await endOfFill(state, {filled: 5, left: state.left});
    assert.equal(notice.title, 'Fabrikam: answers needed');
    assert.doesNotMatch(notice.title + notice.body, /\d/);
  }
});

test('A191: a reopened form whose address is not the job\'s still names its employer and session; its reopening is not news', () => {
  review._reset();
  const list = [session], nothing = () => '';
  assert.equal(noticeSession({session: session.id, url: 'https://ats.example.test/other'}, list, nothing)?.id, session.id, 'the tab\'s own session');
  review.report([session], {url: session.url, session: session.id, tab: 7, total: 2, left: 1});
  assert.equal(noticeSession({tab: 7, url: 'https://ats.example.test/other'}, list, nothing)?.id, session.id, 'the tab the panel reports from');
  assert.equal(noticeSession({session: 'gone', url: 'https://ats.example.test/other'}, list, nothing), null);
  const reopened = {...session, background: {restored: true}}, told = [{title: 'Fabrikam: answers needed', target: {view: 'sessions', session: session.id}}];
  assert.equal(saidBefore(reopened, 'Fabrikam: answers needed', told), true);
  assert.equal(saidBefore(reopened, 'Fabrikam: ready to send', told), false, 'a new state is news');
  assert.equal(saidBefore(session, 'Fabrikam: answers needed', told), false, 'not reopened: said again');
});

// The record the app keeps for a restored job is written by the controller itself: saidBefore must read THAT shape (the first fix read fields it does not carry, so it never fired).
test('A191: the controller\'s own record of a restored job is read as reopened', async () => {
  const records = {s1: {id: 's1'}};
  const restored = {state: 'needs_user_handoff', reason: 'submission_outcome_unknown', mode: 'fill', manualOverride: true, restoredAt: Date.parse('2026-12-22T08:35:00Z')};
  const controller = createBackgroundApplyController({}, {
    store: {interrupted: async () => restored}, browser: {start: () => {}},
    terminals: {list: () => [{id: 's1', url: session.url, background: {}, outcome: '', startedAt: '2020-01-01T00:00:00Z'}], record: id => records[id] || null, report: () => {}},
    notify: () => {}});
  await controller.sweepInterrupted();
  const card = {id: 's1', background: records.s1.background}, told = [{title: 'Fabrikam: answers needed', target: {view: 'sessions', session: 's1'}}];
  assert.equal(saidBefore(card, 'Fabrikam: answers needed', told), true);
});


test('scenario: one application filled, then ready: the bell keeps one line for it, the newest (A197, 210 kept lines)', async () => {
  const files = {}, storage = {readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }, settings: () => ({})}, now = Date.parse('2026-12-22T10:00:00Z');
  const target = {view: 'sessions', session: session.id, job: session.url};
  for (const [at, payload] of [[now - 60000, {total: 12, left: 5, missing: ['Salary']}], [now, {total: 12, left: 0, missing: []}]]) {
    const {title, body, tone} = await endOfFill(payload, {filled: 12 - payload.left, left: payload.left});
    keep(storage, {title, body, tone, target}, at, [session]);
  }
  assert.deepEqual(list(storage, now, [session]).items.map(item => item.title), ['Fabrikam: ready to send']);
});

// A220 (seen live 23 Dec 2026, 0.9.100): a form that waits only for the site's check said "answers needed", and 0.6 s later "the site has a check". The run's judgment is the one voice.
test('scenario: A220, a form waiting only for the site\'s check is said once, as the check', async () => {
  setLocale('en');
  const url = 'https://jobs.example.test/check', now = Date.parse('2026-12-23T00:11:00Z'), sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), records = new Map(), titles = [];
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return {id: 'app', url, stage: 'Kit ready'};
    if (method === 'section') return sections.get(args.name) || '';
    if (method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    return [];
  };
  const controller = createBackgroundApplyController({}, {store: createBackgroundApplyStore({}, {call, now: () => now, stopped: () => false}), now: () => now, started: now - 1000, uuid: () => 'c1',
    terminals: {list: () => [...records.values()], record: id => records.get(id) || null, byUrl: () => [...records.values()][0] || null, remove: id => records.delete(id), report: () => {},
      startForm: item => { records.set(item.id, {...item, startedAt: new Date(now).toISOString()}); return records.get(item.id); }},
    browser: {ready: () => true, start: async () => ({owner: 'o1'}), wake: async () => true, pageSocket: async () => null, closeSession: async () => true}, waiting: {add: () => {}}, tellAway: () => {},
    config: () => ({mode: 'fill', chosenAt: 'c1'}), token: () => 't', notify: title => titles.push(title), log: () => {}});
  assert.equal((await controller.enqueue([{url, title: 'Engineer', company: 'Fabrikam'}], 'fill')).ok, true);
  await controller.handle({action: 'poll', owner: 'o1'});
  const id = [...records.keys()][0];
  assert.equal(controllerSpeaks(records.get(id)), true, 'the fill\'s end is quiet for this form');
  const {proof} = await controller.judgment({background: {session: id, owner: 'o1'}, sketch: {url}}, {answer: 'needs_person', botCheck: true, confidence: 1, step: 'final'});
  await controller.handle({action: 'ready', owner: 'o1', session: id, proof, requiredComplete: true, safe: true});
  assert.deepEqual(titles, [t('serverNotice.siteCheckTitle', {employer: 'Fabrikam'})]);
});
