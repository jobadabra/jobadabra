// "What happened" (renderer/session-steps-list.js; owner, 9 Oct 2026): a session's steps in plain words instead of a terminal. Each state a session card shows
// gets its steps: started, stuck at an account page or with no form, the form read and filled with suggestions, the person's turn, submitted.
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {goName, sessionSteps} from '../../../renderer/session-steps-list.js';

const texts = steps => steps.map(step => `${step.tone}: ${step.text}`);

test('a session\'s steps, for every state its card shows', () => {
  const time = () => '14:45';
  assert.deepEqual(texts(sessionSteps({startedAt: 'x', status: 'running', note: 'Filling the form…'}, null, {time})), ['done: Opened the job in Chrome · 14:45', 'now: Filling the form…']);
  assert.deepEqual(texts(sessionSteps({stuck: 'account', note: 'Needs you: Solve the check, then press "Connexion"'}, {account: true, total: 3, left: 3})),
    ['done: Opened the job in Chrome', 'warn: Needs you: Solve the check, then press "Connexion"']);   // an account page's fields are not the form's
  assert.deepEqual(texts(sessionSteps({stuck: 'no-form'})), ['done: Opened the job in Chrome', 'warn: No application form found on the page yet']);
  const report = {total: 18, left: 12, proposals: [{label: 'a', value: 'Oui'}, {label: 'b', value: ''}, {label: 'c', value: 'Suisse'}]};
  assert.deepEqual(texts(sessionSteps({status: 'done'}, report)),
    ['done: Opened the job in Chrome', 'done: Read the form: 18 required fields', 'done: Filled 6 of 18', 'done: 2 answers suggested for you to check', 'now: Your turn: 12 fields left, then submit in Chrome']);
  assert.equal(texts(sessionSteps({status: 'done'}, {total: 1, left: 0})).at(-1), 'now: Your turn: review and submit in Chrome');
  assert.equal(texts(sessionSteps({status: 'done'}, report, {submitted: true})).at(-1), 'done: Submitted · marked Applied');
});

test('a reopened form keeps what came before: the Stop, then the reopen with its time (#3408)', () => {
  const time = () => '02:17';
  const earlier = [{at: '2026-11-07T01:30:00Z', what: 'stopped'}, {at: '2026-11-07T01:17:00Z', what: 'reopened'}];
  assert.deepEqual(texts(sessionSteps({startedAt: 'x', status: 'running', note: 'Filling the form…', earlier}, null, {time})),
    ['done: Opened the job in Chrome · 02:17', 'done: Stopped by you', 'done: Reopened the form in Chrome · 02:17', 'now: Filling the form…']);
  assert.deepEqual(texts(sessionSteps({earlier: [{at: '', what: 'stopped-other'}, {at: '', what: 'nonsense'}]})), ['done: Opened the job in Chrome', 'done: Stopped (by Chrome or the extension)']);
});

test('the terminal is only for a Claude conversation with the takeover on (resumeOffered); elsewhere the steps, and the terminal one click away', () => {
  const page = readScreenSource(new URL('../../../renderer/pages/session-steps.js', import.meta.url), 'utf8');
  assert.match(page, /export const terminalShown = item => \(resumeOffered\(\) && \(item\.kind \|\| 'claude'\) === 'claude'\) \|\| logAsked\.has\(item\.id\);/);
  const log = readScreenSource(new URL('../../../renderer/pages/session-log.js', import.meta.url), 'utf8');
  assert.match(log, /show\(\$\('ss-log'\), terminalShown\(item\)\);/);
  assert.match(readScreenSource(new URL('../../../renderer/index.html', import.meta.url), 'utf8'), /<ul class="activity-phases" id="ss-steps"><\/ul>/);   // Recent activity's step list, reused
});

test('an email posting says where to send it once, not twice', () => {
  const time = () => '14:45';
  const email = {startedAt: 'x', status: 'running', stuck: 'email', note: 'Send your application to jobs@firma.ch'};
  assert.deepEqual(texts(sessionSteps(email, null, {time})), ['done: Opened the job in Chrome · 14:45', 'warn: Send your application to jobs@firma.ch']);
});

test('a page that tells the person what to do shows its own sentence once, like an email posting', () => {
  const time = () => '14:45';
  const told = {startedAt: 'x', status: 'running', stuck: 'told', note: 'The page says: Rufen Sie uns an: 044 555 01 00'};
  assert.deepEqual(texts(sessionSteps(told, null, {time})), ['done: Opened the job in Chrome · 14:45', 'warn: The page says: Rufen Sie uns an: 044 555 01 00']);
});

test('a page the ladder could not read says so once and asks the person to open it', () => {
  const time = () => '14:45';
  const other = {startedAt: 'x', status: 'running', stuck: 'other', note: 'Jobadabra could not tell how to apply: open the page'};
  assert.deepEqual(texts(sessionSteps(other, null, {time})), ['done: Opened the job in Chrome · 14:45', 'warn: Jobadabra could not tell how to apply: open the page']);
});

// Owner, 5 Nov 2026: "We should have live update log … so that the user gets a good sense even without live preview or opening in the browser" ([ap] 5/7).
test('a hidden-browser session shows its own live log with times, never "in Chrome", its latest step as now', () => {
  const time = at => `10:00:0${at % 10}`;
  const steps = [{at: 1, text: 'Started in Jobadabra\'s browser · Full automation', tone: 'done'}, {at: 2, text: 'Opening the job page', tone: 'done'}, {at: 3, text: 'Filling the form: 4 of 9 required fields', tone: 'done', key: 'fill'}];
  const filling = {status: 'running', note: 'Filling in the background', background: {mode: 'auto', state: 'filling'}, journal: steps};
  assert.deepEqual(texts(sessionSteps(filling, {total: 9, left: 5}, {time})),
    ['done: Started in Jobadabra\'s browser · Full automation · 10:00:01', 'done: Opening the job page · 10:00:02', 'now: Filling the form: 4 of 9 required fields · 10:00:03']);
  const handed = {...filling, background: {mode: 'auto', state: 'needs_user_handoff'}, journal: [...steps, {at: 4, text: 'Handed to you: a bot check', tone: 'warn'}]};
  assert.equal(texts(sessionSteps(handed, null, {time})).at(-1), 'warn: Handed to you: a bot check · 10:00:04');
  const sent = {...filling, outcome: 'submitted', journal: [...steps, {at: 5, text: 'Submitted · marked Applied', tone: 'done'}]};
  assert.equal(texts(sessionSteps(sent, null, {submitted: true, time})).at(-1), 'done: Submitted · marked Applied · 10:00:05', 'said once, done');
  assert.ok(texts(sessionSteps({...filling, journal: []}, null, {time})).length, 'no log yet (the app restarted): the derived steps');
});

test('an application our servers worked on was never opened in Chrome, and its steps do not say so', () => {
  for (const background of [{state: 'cloud'}, {state: 'needs_user_handoff', reason: 'filled_on_server'}, {state: 'needs_user_handoff', reason: 'server_needs_you'}]) {
    assert.equal(texts(sessionSteps({status: 'done', background}))[0], 'done: Handed to our servers');
  }
  const server = {sentAt: 'a', endedAt: 'b'}, time = at => at;
  assert.deepEqual(texts(sessionSteps({background: {state: 'needs_user_handoff', reason: 'filled_on_server', server}}, null, {time})), ['done: Handed to our servers · a', 'done: Filled on our servers · b']);
  assert.deepEqual(texts(sessionSteps({background: {state: 'needs_user_handoff', reason: 'server_needs_you', server}}, null, {time})), ['done: Handed to our servers · a', 'warn: Our servers stopped · b']);
});

// A78 (21 Dec 2026, 0.9.81, met live): a form held in Jobadabra's own browser said "Opened the job in Chrome" and "then submit in Chrome"; nothing is in Chrome. The next button comes from the drawer's card:
// Send while its page is held, else Continue (goName).
test('a form in Jobadabra\'s browser says so, never Chrome, and names the card\'s own next button', () => {
  const time = () => '14:45', held = {startedAt: 'x', status: 'running', note: 'Filling the form…', background: {mode: 'fill', state: 'needs_user_handoff'}};
  assert.deepEqual(texts(sessionSteps(held, null, {time}))[0], 'done: Opened the job in Jobadabra · 14:45');
  const last = (go, left = 1) => texts(sessionSteps({...held, status: 'done'}, {total: 3, left}, {time, go})).at(-1);
  assert.equal(last('Send'), 'now: Your turn: 1 field left, then press Send', 'a held page');
  assert.equal(last('Continue', 2), 'now: Your turn: 2 fields left, then press Continue', 'a closed form');
  assert.equal(last('Continue', 0), 'now: Your turn: review and press Continue', 'a closed form with nothing left');
  for (const go of ['Send', 'Continue']) assert.ok(!/Chrome/.test(texts(sessionSteps({...held, status: 'done'}, {total: 3, left: 1}, {time, go})).join(' | ')));
  assert.equal(last(''), 'now: Your turn: 1 field left, then submit in Chrome', 'a Chrome session (no card of ours) reads as before');
});

// Codex review on #5091: since #5085 a closed application's one button is Continue, kept copy or not; the step must not name a button that is not there.
test('the step names the button the drawer has: Send for a held page, else Continue', () => {
  assert.equal(goName({id: 'a', background: {}}, {id: 'a', live: true}), 'Send');
  for (const background of [{kept: true}, {kept: false}, {}]) assert.equal(goName({id: 'a', background}, {id: 'a', live: false}), 'Continue');
  assert.equal(goName({id: 'a'}, null), '');
});

// A98 (owner's live test of 0.9.85; owner, 22 Dec 2026, AskUserQuestion: "Required + CV upload (Recommended)"): the steps said 7 of 8 where the page's panel said 6 of 7.
// The panel's report carries its one count (`count`); the steps say that, and "Read N form fields" stays the page's own number.
test('A98: the steps say the panel\'s one count when the report carries it', () => {
  const lines = texts(sessionSteps({status: 'done'}, {total: 9, left: 2, count: {total: 8, left: 1}}));
  assert.ok(lines.includes('done: Filled 7 of 8'), lines.join(' | '));
  assert.ok(texts(sessionSteps({status: 'done'}, {total: 8, left: 1})).includes('done: Filled 7 of 8'), 'an older panel without the count: its total and left, as before');
});
