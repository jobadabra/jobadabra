// A form session whose Chrome tab is gone ends by itself: no report from its page for 30 min while the app watched with the extension connected (owner, 17 Dec 2026: "End them").
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import {endClosedPosting, endUnreached, GONE_AFTER_MS, tabGone, watchedSince} from '../../../lib/unreached-forms.js';
import {setLocale} from '../../../i18n/index.js';

const NOW = Date.parse('2026-12-17T12:00:00Z');
const ago = ms => new Date(NOW - ms).toISOString();
const form = (id, extra = {}) => ({id, kind: 'form', url: `https://jobs.example.com/${id}`, title: 'Platform Engineer', company: 'Acme', startedAt: ago(5 * 3600_000), outcome: '', ...extra});
const quiet = {now: NOW, watched: NOW - GONE_AFTER_MS - 1, open: () => null, reportedAt: () => 0};

test('a form session ends when its page has not reported for 30 min while the app watched; an open, busy or young one stays', () => {
  const sessions = [form('gone'), form('open'), form('spoke', {}), form('young', {startedAt: ago(60_000)}), form('hidden', {background: {state: 'queued'}}),
    form('done', {outcome: 'submitted'}), form('claude', {kind: 'claude'}), form('ended', {endedAt: ago(1000)})];
  const look = {...quiet, open: id => id === 'open' ? true : null, reportedAt: id => id === 'spoke' ? NOW - 60_000 : 0};
  assert.deepEqual(tabGone(sessions, look).map(item => item.id), ['gone']);
});

test('nothing ends until the app has watched 30 min: a restart, a sleep or a quiet extension starts the clock again', () => {
  assert.deepEqual(tabGone([form('gone')], {...quiet, watched: NOW - GONE_AFTER_MS + 60_000}), []);
  assert.equal(watchedSince(null, {now: NOW, heard: true, lastLook: 0}), NOW, 'the first look starts the clock');
  assert.equal(watchedSince(NOW - 40 * 60_000, {now: NOW, heard: true, lastLook: NOW - 60_000}), NOW - 40 * 60_000, 'watched without a break: kept');
  assert.equal(watchedSince(NOW - 40 * 60_000, {now: NOW, heard: false, lastLook: NOW - 60_000}), null, 'extension not heard: nothing is known about tabs');
  assert.equal(watchedSince(NOW - 40 * 60_000, {now: NOW, heard: true, lastLook: NOW - 20 * 60_000}), NOW, 'a gap between looks (the Mac slept): start again');
});

test('the owner\'s night: ten sessions whose tabs went with a restart end in one look, each job back in Kit ready, with one toast for the lot', async () => {
  setLocale('en');
  const night = Array.from({length: 10}, (_, at) => form(`s${at}`, {title: `Engineer ${at}`}));
  const steps = [], toasts = [];
  const ended = await endUnreached({list: () => night, now: () => NOW, gone: quiet, toast: notice => toasts.push(notice),
    unapply: async url => { steps.push(`unapply ${url}`); return {ok: true}; }, end: id => steps.push(`end ${id}`)});
  assert.equal(ended, 10);
  assert.deepEqual(steps.slice(0, 2), ['unapply https://jobs.example.com/s0', 'end s0'], 'the job goes back to Kit ready before the session ends');
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].title, /10 applications ended/);
  assert.match(toasts[0].body, /no longer open/);
  assert.equal(toasts[0].tone, 'warn');
});

test('one session gone: its toast names the job', async () => {
  setLocale('en');
  const toasts = [];
  await endUnreached({list: () => [form('one')], now: () => NOW, gone: quiet, toast: notice => toasts.push(notice), unapply: async () => ({ok: true}), end: () => {}});
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].body, /Platform Engineer · Acme/);
});

test('without the gone look (no extension knowledge), only unreached sessions end', async () => {
  const ended = await endUnreached({list: () => [form('gone')], now: () => NOW, toast: () => {}, unapply: async () => ({ok: true}), end: () => {}});
  assert.equal(ended, 0);
});

// The coordinator's two dead sessions (17 Dec 2026), played on their real shapes from the owner's sessions.json (invented job names).
const amazonTold = () => form('amazon', {title: 'Systems Engineer, Managed Operations', company: 'Example Cloud', status: 'done', stage: 'done', stuck: 'told',
  note: "The page says: Sorry, the job you're looking for is not available", accountNeeds: "Sorry, the job you're looking for is not available", startedAt: '2026-12-16T18:48:00Z'});
const waitingAccount = () => form('jobup', {title: 'Software Engineer', company: 'Example Security', stage: 'account', stuck: 'account', accountNeeds: 'Verification code, CV',
  startedAt: '2026-12-08T12:49:00Z', stuckAt: '2026-12-08T12:50:00Z', needsYouSince: '2026-12-08T12:50:00Z'});

test('the coordinator\'s two sessions: a "not available" page told as an instruction, and an account step waiting since 8 Dec, end once their tabs are gone', () => {
  assert.deepEqual(tabGone([amazonTold(), waitingAccount()], quiet).map(item => item.id), ['amazon', 'jobup']);
  const open = {...quiet, open: id => id === 'jobup'};
  assert.deepEqual(tabGone([amazonTold(), waitingAccount()], open).map(item => item.id), ['amazon'], 'a session waiting on the person stays while its tab is open: it is theirs');
});

test('a page the AI calls closed ends its form session at once: the job Closed, the session not submitted, one toast; a hidden run keeps its own hand-over', async () => {
  const {createSessionFlow} = await import('../../../lib/session-flow.js');
  const terminals = await import('../../../lib/terminals.js');
  const apply = await import('../../../lib/apply.js');
  terminals._reset();
  const ended = [];
  const flow = createSessionFlow({terminals, review: {olderTab: () => false, allStates: () => [], queueClose: () => {}}, apply, appLog: () => {}, startClaude: async () => ({ok: true}),
    claudeAllowed: () => false, closeTab: async () => true, postingClosed: item => ended.push(item.id)});
  terminals.startForm({id: 'amazon', url: 'https://jobs.example.com/10534416/systems-engineer', company: 'Example Cloud'});
  const event = {url: 'https://jobs.example.com/10534416/systems-engineer', host: 'jobs.example.com', why: 'site_broken', broken: 'closed', tab: 5, session: 'amazon', needs: 'This posting is closed'};
  assert.equal(flow.stuck(event), 'posting-closed');
  assert.deepEqual(ended, ['amazon']);
  assert.equal(flow.stuck({...event, broken: 'error'}), 'noted', 'a server error is not a closed posting');
  assert.deepEqual(ended, ['amazon']);
  terminals._reset();

  setLocale('en');
  const steps = [], toasts = [];
  await endClosedPosting(amazonTold(), {close: async url => { steps.push(`close ${url}`); return {ok: true, stage: 'Closed'}; }, end: id => steps.push(`end ${id}`), toast: notice => toasts.push(notice)});
  assert.deepEqual(steps, ['close https://jobs.example.com/amazon', 'end amazon']);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].title, 'Posting closed');
});

test('Closed lands only over Saved, Kit ready or Applying: a real application stage is never replaced', async () => {
  const {closePosting} = await import('../../../lib/pipeline-commands.js');
  const storage = {writeText: () => {}, readText: () => '', settings: () => ({}), dataDir: os.tmpdir(), workspace: () => 'test'};
  for (const [stage, expected] of [['Applying', 'Closed'], ['Kit ready', 'Closed'], ['Applied', 'Applied'], ['Interview scheduled', 'Interview scheduled']]) {
    const calls = [];
    const call = async (_, entity, method, kwargs) => { calls.push(method); return method === 'get' ? {id: 'r1', stage} : {}; };
    const result = await closePosting(storage, 'https://jobs.example.com/x', call).catch(error => ({error: error.message}));
    assert.equal(result.stage, expected, stage);
    assert.equal(calls.includes('update'), expected === 'Closed', stage);
  }
});
