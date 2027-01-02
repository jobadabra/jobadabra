// One status per application state (renderer/drawer-status.js): the band, its path and the list row never contradict each other (seen live on 0.9.84, 21 Dec 2026).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {drawerStatus, rowStatus, sendOf, elapsedLabel} from '../../../renderer/drawer-status.js';
import {liveCard, sessionCard} from '../../../renderer/live-card.js';

const AT = Date.parse('2026-12-21T12:00:00Z');
const itemOf = background => ({id: 'a', kind: 'form', url: 'https://jobs.example.test/a', company: 'Northwind', title: 'Engineer', status: 'done', background: {mode: 'fill', ...background}});
const of = (background, more = {}) => drawerStatus({background: itemOf(background).background, card: sessionCard(itemOf(background)), ...more});
const marks = status => status.path.map(step => step.mark);

const STATES = {
  reopening: {background: {state: 'filling', restored: true}, kind: 'reopening', tone: 'info', path: ['now', 'todo', 'todo']},
  ready: {background: {state: 'ready_for_review', readyToSendAt: AT}, kind: 'ready', tone: 'good', path: ['done', 'todo', 'todo']},
  checking: {background: {state: 'ready_for_review', send: {step: 'checking', at: AT, since: AT}}, kind: 'sending', tone: 'info', path: ['done', 'now', 'todo']},
  waiting: {background: {state: 'submitting', submittedAt: AT}, kind: 'sending', tone: 'info', path: ['done', 'done', 'now']},
  unknown: {background: {state: 'needs_user_handoff', reason: 'submission_outcome_unknown', submittedAt: AT}, kind: 'unknown', tone: 'warn', path: ['done', 'done', 'now']},
  refused: {background: {state: 'needs_user_handoff', reason: 'submission_outcome_unknown', submittedAt: AT, afterPress: 'spam'}, kind: 'refused', tone: 'bad', path: ['done', 'done', 'failed']},
  waits: {background: {mode: 'auto', state: 'waiting_to_submit', readyAt: AT, sendWaits: true}, kind: 'waits', tone: 'warn', path: ['done', 'now', 'todo']},
  answerCheck: {background: {mode: 'auto', state: 'waiting_to_submit', readyAt: AT, answerCheck: true}, kind: 'waits', tone: 'warn', path: ['done', 'now', 'todo']},
  sent: {background: {state: 'receipt_confirmed', submittedAt: AT}, kind: 'sent', tone: 'good', path: ['done', 'done', 'done']},
};
for (const [name, want] of Object.entries(STATES)) {
  test(`${name}: one kind, one colour, and the path, the words and the row agree`, () => {
    const status = of(want.background);
    assert.deepEqual([status.kind, status.tone, marks(status)], [want.kind, want.tone, want.path]);
    assert.ok(status.title && status.text, 'it says what is going on');
    const said = `${status.title} ${status.text}`;
    if (status.working) assert.doesNotMatch(said, /your turn|ready to send|press Send|submit it yourself/i, 'the app at work asks nothing of the person');
    assert.equal(status.kind === 'sent', /^(Sent|Submission confirmed)/.test(status.title), 'only a sent one says it went out');
    assert.doesNotMatch(said, /Chrome|page is hidden/i);
    const row = rowStatus(itemOf(want.background));
    assert.deepEqual([row.kind, row.tone, row.icon], [status.kind, status.tone, status.icon], 'the list row shows the same');
  });
}

test('a reopening form names its step from what the page said, never a made-up one', () => {
  const background = {state: 'filling', restored: true};
  assert.equal(of({state: 'queued', restored: true}).text, 'Opening the page');
  assert.equal(of(background).text, 'Putting back your answers');
  assert.equal(of(background, {facts: {filled: 5, fields: 8}}).text, 'Putting back your answers, 5 of 8');
  assert.equal(of(background, {facts: {filled: 8, fields: 8}}).text, 'Checking');
  assert.equal(of(background).path[0].label, 'Reopening');
});

// 24 Dec 2026, the owner's restart: six kept forms said "Reopening" while two at a time were opened.
test('a kept form queued behind the others waits for its turn; the one being opened says Reopening', () => {
  const queued = of({state: 'queued', restored: true, waitsForSlot: true});
  assert.deepEqual([queued.kind, queued.title, queued.moving, queued.path[0].label], ['queued', 'Waiting for its turn', false, 'Filled']);
  assert.match(queued.text, /^Jobadabra restarted\. It opens this form again and puts back the same answers\. Nothing is sent\.$/);
  assert.equal(of({state: 'queued', restored: true, pressed: true, waitsForSlot: true}).text, 'Jobadabra opens this form again and puts back the same answers. Nothing is sent.');
  assert.equal(of({state: 'queued', restored: true}).kind, 'reopening');
});

test('a form with answers left names them and does not send the person to the site to submit', () => {
  const status = drawerStatus({background: {state: 'ready_for_review'}, card: {kind: 'review', step: 'finishForm', title: 'Finish the fields', note: 'submit it yourself'}, names: ['Salary expectation', 'Notice period']});
  // Why-changed: the title named every question — owner, 22 Dec 2026, via coordinator 27, A138 ("too long/verbose"): only the count; the names are the list under it.
  assert.equal(status.title, '2 questions left');
  assert.doesNotMatch(status.text, /yourself/i);
});

test('a press reads as sending before the app has said so, and then follows the app', () => {
  assert.deepEqual(sendOf({state: 'ready_for_review'}, AT), {step: 'checking', at: AT});
  assert.equal(sendOf({send: {step: 'pressing', at: AT}}, AT).step, 'pressing');
  assert.equal(sendOf({state: 'submitting', submittedAt: AT}, AT).step, 'waiting');
  assert.equal(sendOf({state: 'ready_for_review'}), null);
  assert.equal(elapsedLabel(0), '');
  assert.equal(elapsedLabel(1000, 68000), '1:07');
});

test('an outcome the app already has beats this window\'s own press', () => {
  assert.equal(sendOf({state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}, AT), null);
});

test('Full automation says it sends after the last answer; a form our servers filled claims nothing to read here', () => {
  const asked = drawerStatus({background: {state: 'needs_user_handoff', mode: 'auto'}, card: {kind: 'review', step: 'finishForm', title: 't', note: 'sends it by itself', asks: 1}, names: ['Salary']});
  assert.equal(asked.text, 'sends it by itself');
  const served = drawerStatus({background: {state: 'needs_user_handoff', reason: 'filled_on_server'}, card: {kind: 'served', tone: 'good', title: 'Filled on our servers', note: 'Kept until Friday.'}});
  assert.deepEqual([served.title, served.text, marks(served)], ['Filled on our servers', 'Kept until Friday.', ['done', 'todo', 'todo']]);
});

test('a Sent band does not give the press time as the time the site received it', () => {
  assert.doesNotMatch(of({state: 'receipt_confirmed', submittedAt: AT}).text, /\d:\d\d/);
});

// The two warnings the apply suite reads (21 Dec 2026): what follows a site's check, and that a countdown sends by itself.
test('a site check says what to do on the page and after it; a countdown keeps its warning', () => {
  const held = {mode: 'fill', state: 'manual_submit_required', reason: 'captcha_runtime', manualOverride: true};
  assert.equal(of(held).text, 'Solve the check, then Jobadabra goes on. You press Send.', 'the run goes on after the check (#5127)');
  for (const theirs of [{check: {again: 2}}, {manualOverride: false}]) assert.match(of({...held, ...theirs}).text, /Solve the check on the page yourself.*After the check, use the page's own Submit\./, JSON.stringify(theirs));
  assert.equal(of({...held, submittedAt: AT}).text, 'Solve it here, and your application goes on by itself.', 'a check after the Send: it goes on from the check, no Submit asked (A148)');
  assert.deepEqual(drawerStatus({background: {...held, submittedAt: AT}, card: liveCard({...held, submittedAt: AT})}).path.map(step => step.mark), ['done', 'done', 'now'], 'Send pressed is done while the check stands (A148)');
  const waiting = {mode: 'auto', state: 'waiting_to_submit', dueAt: AT};
  assert.match(of(waiting).text, /Nothing is sent until the timer ends\. Stop keeps the filled form/);
});

// A151 (owner's Amboss case, 22 Dec 2026): the site said it could not verify the check, so it was not sent; the card and the row say so and ask no "was it sent?".
test('a send the site refused for its check: not sent, solve it again, no "was it sent?"', () => {
  const refused = {mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', manualOverride: true, submittedAt: AT, afterPress: 'check_failed'};
  assert.match(liveCard(refused).note, /could not verify the check/);
  assert.equal(of(refused).kind, 'refused');
  assert.match(drawerStatus({background: refused, card: liveCard(refused)}).path.at(-1).label, /check not verified/);
});

test('A127: a reopened page that already counts its fields says the count, not "Opening the page"', () => {
  assert.equal(of({state: 'queued', restored: true}, {facts: {filled: 5, fields: 7}}).text, 'Putting back your answers, 5 of 7');
  assert.equal(of({state: 'preflight', restored: true}, {facts: {filled: 3, fields: 7}}).text, 'Putting back your answers, 3 of 7');
});

test('A138: a long question never enters the card\'s title, which counts what the list below names', () => {
  const long = 'If hired, will you require immigration sponsorship or relocation support to work in the country where this role is based, now or in the future?';
  const names = ['Location', long, 'Do you consent to Nimbus Labs retaining your personal data for up to 24 months?'];
  const status = drawerStatus({background: {state: 'ready_for_review', mode: 'auto'}, card: {kind: 'review', asks: 3, title: '', note: 'It sends by itself.'}, names});
  assert.equal(status.title, '3 questions left');
  assert.equal(drawerStatus({background: {state: 'ready_for_review'}, card: {kind: 'review', step: 'finishForm', title: 'Finish'}, names: [long]}).title, '1 question left');
  assert.doesNotMatch(status.title, /Location|immigration|consent/);
});

// A166 (owner, live on 0.9.89, 22 Dec 2026: "the 'Click you are a human' not showed/detected in the drawer"; approved the render "Yes, ship it (Recommended)").
test('a site check on the form before any Send is the first step, and the questions left stay listed', () => {
  const background = {mode: 'auto', state: 'ready_for_review', readyAt: 1}, facts = {left: [{label: 'Notice period', x: 0, y: 0, w: 1, h: 1}], fields: 3, filled: 2};
  const before = liveCard(background, facts, {asks: 1, takes: true});
  assert.notEqual(before.title, 'Solve the site’s check');
  const card = liveCard(background, facts, {asks: 1, takes: true, check: true});
  assert.deepEqual([card.kind, card.title, card.live, card.input, card.submit, card.names], ['check', 'Solve the site’s check', true, true, null, 1]);
  assert.match(card.note, /^Solve it on the page here first\. After your last answer/);
  assert.match(liveCard({...background, mode: 'fill'}, facts, {asks: 1, check: true}).note, /send your application\.$/);
  assert.equal(drawerStatus({background, card, names: ['Notice period']}).title, 'Solve the site’s check');
});

// A98 (owner's live test of 0.9.85; owner, 22 Dec 2026, AskUserQuestion: "Required + CV upload (Recommended)"): the drawer said 8 of 8 (every field the page holds) where the panel said
// 6 of 7. With the panel's one count reported, the drawer's step says that count; before the panel has said it, the page's own count stays.
test('A98: a reopening form says the panel\'s one count when it is known', () => {
  assert.equal(of({state: 'filling', restored: true}, {facts: {filled: 8, fields: 8}, count: {total: 8, left: 1}}).text, 'Putting back your answers, 7 of 8');
  assert.equal(of({state: 'filling', restored: true}, {facts: {filled: 8, fields: 9}, count: {total: 8, left: 0}}).text, 'Checking', 'nothing left in the one count');
  assert.equal(of({state: 'filling', restored: true}, {facts: {filled: 5, fields: 7}}).text, 'Putting back your answers, 5 of 7', 'no count yet: the page\'s own');
});

test('"Send pressed" shows the time of the press that counted, not an earlier refused one', () => {
  const first = AT - 120_000, pressed = of({state: 'receipt_confirmed', submittedAt: first, humanSubmittedAt: AT}).path[1].time;
  assert.equal(pressed, of({state: 'receipt_confirmed', submittedAt: AT}).path[1].time);
  assert.notEqual(pressed, of({state: 'receipt_confirmed', submittedAt: first}).path[1].time);
});

test('A175: one question left is "it", more are "them"', () => {
  const said = names => drawerStatus({background: {state: 'needs_user_handoff'}, card: {kind: 'review', step: 'finishForm', title: 't', note: 'n'}, names}).text;
  assert.equal(said(['Salary']), 'Finish it here. Send comes after.');
  assert.equal(said(['Salary', 'Notice period']), 'Finish them here. Send comes after.');
});

test('no answer from our server: Full automation says that the Send waits, the person\'s own says to press it again', () => {
  const waits = of(STATES.waits.background), person = of({state: 'ready_for_review', readyToSendAt: AT, sendWaits: true});
  assert.deepEqual([waits.title, waits.text], ['Send waits', 'Our server did not answer. Jobadabra sends it as soon as it does.']);
  assert.deepEqual([person.kind, person.title, person.text], ['ready', 'Nothing was sent yet', 'Our server did not answer. Press Send again.']);
});

test('this computer is signed out: the card says so and where to sign in, for both ways of sending', () => {
  const waits = of({...STATES.waits.background, sendSignedOut: true}), person = of({state: 'ready_for_review', readyToSendAt: AT, sendWaits: true, sendSignedOut: true});
  assert.deepEqual([waits.kind, waits.title, waits.text], ['waits', 'Send waits', 'This computer is signed out. Sign in under Settings → Data & backup, and Jobadabra sends it.']);
  assert.deepEqual([person.kind, person.title, person.text], ['ready', 'Nothing was sent yet', 'This computer is signed out. Sign in under Settings → Data & backup, then press Send.']);
});

test('an answer nobody could check: the ready form names it, and Send is the person\'s', () => {
  const status = of({mode: 'fill', state: 'ready_for_review', readyToSendAt: AT, uncheckedAnswer: 'How long is your notice period?'});
  assert.deepEqual([status.kind, status.text], ['ready', 'We could not check this answer: “How long is your notice period?”. Read it, then press Send.']);
});

// 30 Dec 2026 (JOBADABRA-APP-7B/7C, the owner's app 0.9.117): a filled form that also had the site's check crashed the drawer ("reading 'hint'").
test('a full form with the site\'s check still open says to solve the check, and nothing says it is ready to send', () => {
  const background = {mode: 'fill', state: 'needs_user_handoff', reason: 'manual_submit_required'};
  const card = liveCard(background, {left: [], fields: 8, filled: 8}, {check: true});
  assert.equal(card.kind, 'check'); assert.equal(card.full, undefined);
  const status = drawerStatus({background, card, facts: {fields: 8, filled: 8}});
  assert.deepEqual([status.kind, status.title, status.text], ['yours', card.title, card.note]);
});
