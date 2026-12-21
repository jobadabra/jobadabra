// The one event per application (lib/application-report.js), driven through the app's real session list and PostHog's real property filter.
// Guard: privacy — no address, employer, job title, question or answer leaves the computer, only words from fixed lists.
import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {cleanProps, EVENTS} from '../../../lib/analytics.js';
import {createApplicationReport, ENDS, MODES, REASONS, siteOf, whyHeld} from '../../../lib/application-report.js';
import {HOLDS, NOTICES} from '../../../lib/background-apply-words.js';
import * as terminals from '../../../lib/terminals.js';

let sent, timers, report, kept, forMe;
const begin = () => {
  const setTimer = (fn, ms) => { const timer = {fn, ms, on: true}; timers.push(timer); return timer; }, clearTimer = timer => { if (timer) timer.on = false; };
  report = createApplicationReport({track: (name, props) => sent.push({name, props}), bySchedule: id => forMe.has(id), formOf: id => kept.get(id), setTimer, clearTimer});
  terminals.onChange(report.session);
  terminals.onOutcome(report.outcome);
};
beforeEach(() => { sent = []; timers = []; kept = new Map(); forMe = new Set(); begin(); });
afterEach(() => { terminals.onChange(() => {}); terminals.onOutcome(() => {}); terminals._reset(); });

const settled = () => new Promise(resolve => setImmediate(resolve));
const rest = () => { for (const timer of timers.filter(item => item.on && item.ms !== 24 * 60 * 60_000)) { timer.on = false; timer.fn(); } };
const state = (id, value, reason = '', more = {}) => { terminals.record(id).background = {mode: 'fill', ...terminals.record(id).background, state: value, reason, ...more}; terminals.report(id, {event: 'note', message: 'step'}); };
const open = async (id, mode = '') => { terminals.startForm({id, url: `https://boards.greenhouse.io/samclinic/${id}`, title: 'Night nurse', company: 'Sam Clinic'}); if (mode) state(id, 'queued', '', {mode}); await settled(); };
const ask = more => ({label: 'Expected salary at Sam Clinic', required: true, type: 'text', ...more});
const form = (id, more = {}) => report.form({id, url: 'https://boards.greenhouse.io/samclinic/apply', total: 8, left: 1, asks: [ask()], ...more});
const said = () => sent.filter(({name}) => name === 'application').map(({props}) => [props.mode, props.ended, props.step, props.reason || '']);

test('Background: started, held at a question, answered, sent: the last event is the result', async () => {
  await open('b1', 'fill');
  state('b1', 'filling'); form('b1');
  state('b1', 'needs_user_handoff', 'incomplete_or_uncertain'); rest();
  form('b1', {left: 0, asks: []}); rest();
  state('b1', 'ready_for_review'); rest();
  terminals.setOutcome('b1', 'submitted');
  assert.deepEqual(said(), [['background', 'started', 'open', ''], ['background', 'handed', 'fill', 'required-question'], ['background', 'handed', 'ready', 'ready-to-send'], ['background', 'sent', 'send', '']]);
  assert.equal(new Set(sent.map(({props}) => props.attempt)).size, 1, 'one application');
  terminals.remove('b1');
  assert.equal(sent.filter(({name}) => name === 'application').length, 4, 'taken off the list after its end: nothing new');
});

test('Full automation and Apply for me are told apart, and a receipt is a send', async () => {
  forMe.add('m1');
  for (const id of ['a1', 'm1']) { await open(id, 'auto'); form(id, {left: 0, asks: []}); for (const step of ['filling', 'waiting_to_submit', 'submitting', 'receipt_confirmed']) state(id, step); }
  assert.deepEqual(said().filter(row => row[1] === 'sent'), [['full-automation', 'sent', 'send', ''], ['apply-for-me', 'sent', 'send', '']]);
  assert.equal(sent.at(-1).props.ready, true);
});

test('Standard: a filled form is the person\'s to send; stopped, closed and never reached say so', async () => {
  await open('c1'); form('c1', {left: 0, asks: []}); rest();
  await open('c2'); terminals.remove('c2');
  await open('c3'); terminals.noteStuck('c3', 'no-form', 'boards.greenhouse.io'); rest();
  assert.deepEqual(said(), [['standard', 'started', 'open', ''], ['standard', 'handed', 'ready', 'ready-to-send'], ['standard', 'started', 'open', ''], ['standard', 'stopped', 'open', ''], ['standard', 'started', 'open', ''], ['standard', 'failed', 'open', 'no-form']]);
});

test('the form check\'s "incomplete or uncertain" always names what it was', () => {
  const at = (more, held) => whyHeld({total: 8, left: 1, asks: [], ...more}, held);
  assert.deepEqual([at({asks: [ask()]}), at({asks: [ask({type: 'file'})]}), at({asks: [ask({agreement: true, type: 'checkbox'})]}), at({asks: [ask({agreement: true}), ask()]}), at({}), at({left: 0, needs: 'Check it'}), at({left: 0}), at({left: 8}), whyHeld(null), at({account: true})],
    ['required-question', 'file', 'consent', 'required-question', 'required-question', 'needs-you', '', 'nothing-filled', 'nothing-filled', 'account']);
  for (const hold of HOLDS) assert.ok(REASONS.has(at({}, [hold])), hold);
  assert.ok(![...REASONS].some(reason => /incomplete-or-uncertain/.test(reason)));
});

test('every hand-over the app knows has its own reason, none is "other"', () => {
  const person = new Set(['stopped', 'cancelled', 'incomplete_or_uncertain']);
  assert.deepEqual(Object.keys(NOTICES).filter(reason => !person.has(reason) && !REASONS.has(reason.replace(/_/g, '-'))), []);
});

test('nothing about the job, the employer or an answer leaves: only fixed words, flags, seconds and a hash', async () => {
  await open('p1', 'fill'); form('p1'); state('p1', 'needs_user_handoff', 'Sam Clinic asked for a badge'); rest();
  assert.equal(sent.at(-1).props.reason, 'other', 'a reason we do not know is never passed on');
  for (const {name, props} of sent) {
    assert.ok(EVENTS.includes(name));
    assert.deepEqual(cleanProps(props), props, 'PostHog\'s filter keeps all of it');
    assert.ok(MODES.includes(props.mode) && ENDS.includes(props.ended) && /^[0-9a-f]{12}$/.test(props.attempt));
    assert.ok(!/sam|nurse|salary|http|p1"/i.test(JSON.stringify(props)));
  }
  assert.deepEqual([siteOf('https://boards.greenhouse.io/samclinic/1'), siteOf('https://jobs.samclinic.example/1'), siteOf('')], ['greenhouse', 'other', 'other'], 'an unknown site is not even a hash');
});

test('after a restart an old held job is not told again; one that moves is, with its form\'s own reason', async () => {
  await open('r1', 'fill'); form('r1'); state('r1', 'needs_user_handoff', 'incomplete_or_uncertain', {handoffAt: Date.parse(terminals.get('r1').startedAt) - 86400_000});
  sent = []; timers = []; kept.set('r1', {id: 'r1', total: 8, left: 1, asks: [ask()]}); begin();
  terminals.report('r1', {event: 'note', message: 'still here'}); await settled(); rest();
  assert.deepEqual(said(), []);
  state('r1', 'manual_submit_required', 'captcha_runtime'); rest();
  assert.deepEqual(said(), [['background', 'handed', 'fill', 'captcha-runtime']]);
});

test('closing the app tells what still waits, and a tracker that fails never reaches applying', async () => {
  await open('q1', 'fill'); form('q1'); state('q1', 'needs_user_handoff', 'sign_in_required'); report.flush();
  assert.deepEqual(said().at(-1), ['background', 'handed', 'fill', 'sign-in-required']);
  const broken = createApplicationReport({track: () => { throw new Error('offline'); }});
  broken.session('update', {id: 'x', kind: 'form', url: '', startedAt: ''}); await settled(); broken.form({id: 'x'}); broken.flush();
});

test('an application kept over a restart is not told again, and its send, stop or removal still is', async () => {
  for (const id of ['s1', 's2', 's3']) { await open(id); form(id, {left: 0, asks: []}); kept.set(id, {id, url: 'https://boards.greenhouse.io/samclinic/apply', total: 8, left: 0, asks: []}); }
  await open('s4');
  sent = []; timers = []; begin(); report.restored(terminals.list()); await settled(); rest();
  assert.deepEqual(said(), []);
  terminals.setOutcome('s1', 'submitted'); terminals.remove('s1');   // sent, with no word from the session list before it (Codex on #5046)
  terminals.setOutcome('s2', 'not submitted'); terminals.remove('s4');
  assert.deepEqual(said(), [['standard', 'sent', 'send', ''], ['standard', 'stopped', 'open', '']], 's2 had already come to rest with the person');
});

const afters = () => sent.filter(({name}) => name === 'application_after').map(({props}) => [props.reason, props.after]);

test('a hand-over says within a day what came of it: finished, left or returned, once, with its first reason', async () => {
  await open('f1', 'fill'); state('f1', 'needs_user_handoff', 'incomplete_or_uncertain'); form('f1'); rest();
  state('f1', 'ready_for_review'); rest();
  assert.deepEqual(afters(), [], 'still the person\'s');
  terminals.setOutcome('f1', 'submitted');
  assert.deepEqual(afters(), [['required-question', 'finished']]);
  terminals.remove('f1');
  assert.equal(afters().length, 1, 'once per hand-over');

  await open('s1'); form('s1', {left: 0, asks: []}); rest(); terminals.remove('s1');
  assert.deepEqual(afters().slice(1), [], 'a Chrome form taken off the list may have been sent there: nothing is told');
  await open('l1', 'fill'); state('l1', 'needs_user_handoff', 'incomplete_or_uncertain'); form('l1'); rest();
  terminals.remove('l1');
  await open('l2', 'fill'); state('l2', 'needs_user_handoff', 'incomplete_or_uncertain'); form('l2'); rest();
  const day = timers.filter(timer => timer.on && timer.ms === 24 * 60 * 60_000);
  assert.equal(day.length, 1, 'one day-long wait for the hand-over still open');
  day[0].on = false; day[0].fn();
  assert.deepEqual(afters().slice(1), [['required-question', 'left'], ['required-question', 'left']]);

  await open('r1', 'fill'); state('r1', 'needs_user_handoff', 'incomplete_or_uncertain'); form('r1'); rest();
  state('r1', 'filling'); rest();
  state('r1', 'needs_user_handoff', 'manual_submit_required'); rest();
  assert.deepEqual(afters().slice(3), [['required-question', 'returned']]);
});

test('an application_after carries only a hash, a mode, a reason word, a word and seconds', async () => {
  await open('p1', 'fill'); state('p1', 'needs_user_handoff', 'incomplete_or_uncertain'); form('p1'); rest();
  terminals.setOutcome('p1', 'submitted');
  const event = sent.find(({name}) => name === 'application_after');
  assert.deepEqual(Object.keys(cleanProps(event.props)).sort(), ['after', 'attempt', 'mode', 'reason', 'seconds']);
  assert.ok(EVENTS.includes('application_after'));
});
