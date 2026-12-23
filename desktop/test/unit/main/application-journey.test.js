// The journey reducer's invariants (lib/application-journey.js header), one test each; the scenarios are in test/unit/main/journeys.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {STUCK, journey, journeyStep} from '../../../lib/application-journey.js';

const form = (extra = {}) => ({kind: 'form', stuck: '', stage: '', accountState: '', accountNeeds: '', note: '', ...extra});

test('1: a finished application never changes step', () => {
  for (const event of [{type: 'stage', stage: 'form'}, {type: 'account', state: 'created'}, {type: 'stuck', why: 'account'}]) {
    assert.deepEqual(journey(form({outcome: 'submitted'}), event).set, {});
  }
  assert.equal(journeyStep(form({outcome: 'submitted', stage: 'form'})).step, 'ended');
});

test('2: "no form" never lands on an application at the account step', () => {
  assert.deepEqual(journey(form({stage: 'account'}), {type: 'stuck', why: 'no-form'}), {set: {}, result: false});
  assert.equal(journey(form(), {type: 'stuck', why: 'no-form'}).set.stuck, 'no-form');   // before the account step it does
});

test('3: stuck at the account step: only a new need changes it', () => {
  const at = form({stuck: 'account', stage: 'account', note: 'This site needs an account'});
  assert.deepEqual(journey(at, {type: 'stuck', why: 'incomplete', needs: 'x'}).set, {});
  assert.deepEqual(journey(at, {type: 'stuck', why: 'account'}).set, {});
  assert.deepEqual(journey(at, {type: 'stuck', why: 'account', needs: 'Verification code'}).set, {note: 'Needs you: Verification code', accountNeeds: 'Verification code'});
});

test('4: "incomplete" is cleared only by clear-stuck', () => {
  const at = form({stuck: 'incomplete', accountNeeds: 'n'});
  assert.deepEqual(journey(at, {type: 'stage', stage: 'form'}).set, {stage: 'form'});
  assert.deepEqual(journey(at, {type: 'clear-stuck'}).set, {stuck: '', accountNeeds: '', note: 'Form open in Chrome'});
});

test('5: only fixed values are written, a need at most 80 characters', () => {
  assert.deepEqual(journey(form(), {type: 'stage', stage: 'somewhere'}).set, {});
  assert.deepEqual(journey(form(), {type: 'account', state: 'maybe'}).set, {});
  assert.deepEqual(journey(form(), {type: 'stuck', why: 'lost'}).set, {});
  assert.equal(journey(form(), {type: 'stuck', why: 'account', needs: 'x'.repeat(200)}).set.accountNeeds.length, 80);
  assert.deepEqual(journey(form(), {type: 'stuck', why: 'account', accountStep: 'teleport'}).set.accountStep, undefined);
});

test('6: the account record: terms accepted (at most 3, 80 characters each, once each) and the code from the mail, only on a running application', () => {
  const a = form({});
  assert.deepEqual(journey(a, {type: 'account-fact', fact: 'terms', text: '  I accept   the terms '}).set, {accountTerms: ['I accept the terms']});
  assert.deepEqual(journey(form({accountTerms: ['I accept the terms']}), {type: 'account-fact', fact: 'terms', text: 'I accept the terms'}).set, {}, 'once');
  assert.deepEqual(journey(form({accountTerms: ['a', 'b', 'c']}), {type: 'account-fact', fact: 'terms', text: 'd'}).set, {}, 'at most 3');
  assert.equal(journey(a, {type: 'account-fact', fact: 'terms', text: 'x'.repeat(200)}).set.accountTerms[0].length, 80);
  assert.deepEqual(journey(a, {type: 'account-fact', fact: 'terms', text: ''}).set, {}, 'nothing named, nothing recorded');
  assert.deepEqual(journey(a, {type: 'account-fact', fact: 'code'}).set, {accountCode: true});
  assert.deepEqual(journey(form({accountCode: true}), {type: 'account-fact', fact: 'code'}).set, {});
  assert.deepEqual(journey(a, {type: 'account-fact', fact: 'password'}).set, {}, 'only fixed facts');
  assert.deepEqual(journey(form({outcome: 'submitted'}), {type: 'account-fact', fact: 'code'}).set, {}, 'a finished application never changes');
});

test('invariant 7: an email need is reported like no-form (never over the account step) and a later no-form does not replace it', () => {
  const posting = {kind: 'form', stuck: '', stage: ''};
  const first = journey(posting, {type: 'stuck', why: 'email', needs: 'jobs@firma.ch'});
  assert.deepEqual([first.set.stuck, first.set.note, first.set.accountNeeds], ['email', 'Send your application to jobs@firma.ch', 'jobs@firma.ch']);
  assert.deepEqual(journey({...posting, ...first.set}, {type: 'stuck', why: 'no-form'}).set, {});
  assert.deepEqual(journey({...posting, stage: 'account'}, {type: 'stuck', why: 'email', needs: 'jobs@firma.ch'}).set, {});
});

test('invariant 7: a page that tells the person what to do (told: a phone number, a visit, a closed notice) is reported like email, with the page\'s own sentence as the need', () => {
  const posting = {kind: 'form', stuck: '', stage: ''};
  const first = journey(posting, {type: 'stuck', why: 'told', needs: 'Rufen Sie uns an: 044 555 01 00'});
  assert.deepEqual([first.set.stuck, first.set.note, first.set.accountNeeds], ['told', 'The page says: Rufen Sie uns an: 044 555 01 00', 'Rufen Sie uns an: 044 555 01 00']);
  assert.deepEqual(journey({...posting, ...first.set}, {type: 'stuck', why: 'no-form'}).set, {}, 'a later no-form does not replace it');
  assert.deepEqual(journey({...posting, stage: 'account'}, {type: 'stuck', why: 'told', needs: 'x'}).set, {}, 'never over the account step');
  assert.equal(journeyStep({...posting, ...first.set}).needs, 'The page says: Rufen Sie uns an: 044 555 01 00');
});

test('invariant 7: a page the ladder could not read (other) is reported like email and told, with a fixed label as the need, never page text', () => {
  const posting = {kind: 'form', stuck: '', stage: ''};
  const first = journey(posting, {type: 'stuck', why: 'other', needs: 'Send your CV to the address in the footer of this page'});
  assert.deepEqual([first.set.stuck, first.set.note, first.set.accountNeeds], ['other', 'Jobadabra could not tell how to apply: open the page', 'how to apply is unclear'], 'the page\'s sentence is not kept');
  assert.deepEqual(journey({...posting, ...first.set}, {type: 'stuck', why: 'no-form'}).set, {}, 'a later no-form does not replace it');
  assert.deepEqual(journey({...posting, stage: 'account'}, {type: 'stuck', why: 'other'}).set, {}, 'never over the account step');
  assert.equal(journeyStep({...posting, ...first.set}).needs, 'Jobadabra could not tell how to apply: open the page');
  assert.ok(STUCK.includes('other'));
});

test('browser and unattributed extension stops never say the person pressed Stop (#3410)', () => {
  for (const source of ['browser', 'unknown']) {
    const session = form({stage: 'form'});
    Object.assign(session, journey(session, {type: 'stop', source}).set);
    assert.equal(session.stuck, 'stopped', 'all stop safety behavior remains in force');
    assert.doesNotMatch(session.note, /by you|you stopped/i);
    assert.doesNotMatch(journeyStep(session).needs, /by you|you stopped/i);
    assert.match(journeyStep(session).needs, /Reopen form/);
  }
  const session = form();
  Object.assign(session, journey(session, {type: 'stop', source: 'user'}).set);
  assert.match(journeyStep(session).needs, /Stopped by you/);
});

test('a stop stores its origin for the screen to translate: user, browser, else unknown (#3410, Gitar on #3445)', () => {
  for (const [source, stored] of [['user', 'user'], ['browser', 'browser'], ['unknown', 'unknown'], [undefined, 'unknown'], ['page', 'unknown']]) {
    const session = form({stage: 'form'});
    assert.equal(journey(session, {type: 'stop', source}).set.stopSource, stored, `a stop from ${source}`);
  }
});

test('a legacy stopped session with no recorded explanation cannot claim a user Stop', () => {
  const step = journeyStep(form({stuck: 'stopped', stage: 'form'}));
  assert.doesNotMatch(step.needs, /by you|you stopped/i);
  assert.match(step.needs, /Reopen form/);
});

// Claude review of #4808: an AI stop on the form page says so too, not an empty need.
test('an AI that cannot answer is said on the form page and before it', () => {
  for (const [stage, step] of [['form', 'form'], ['account', 'account'], ['posting', 'posting'], [undefined, 'posting']]) {
    const said = journeyStep({stage, stuck: 'ai_stopped'});
    assert.deepEqual([said.step, /The AI cannot answer/.test(said.needs)], [step, true], String(stage));   // the step the session was at, with the AI sentence
  }
});

test('a Send in the person\'s own Chrome stays on its session until it is settled; a hidden session never has one', () => {
  const session = {kind: 'form', url: 'https://jobs.example/1'};
  assert.deepEqual(journey(session, {type: 'sent', at: 1000}), {set: {sentAt: 1000}, result: true});
  assert.deepEqual(journey({...session, sentAt: 1000}, {type: 'sent', at: 0}).set, {sentAt: 0});
  assert.deepEqual(journey(session, {type: 'sent', at: 0}).set, {}, 'nothing was open: nothing to save');
  assert.deepEqual(journey({...session, kind: 'claude'}, {type: 'sent', at: 1000}).set, {});
});
