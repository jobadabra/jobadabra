// Always on's dialog moments (spec docs/superpowers/specs/2026-11-02-always-on-moments-design.md): a missed check is found when the app starts or wakes, the offer opens once, and never when it is on, cannot run, or in setup.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMoments, missedCheck, MISSED_GRACE_MS} from '../../../lib/always-on-moments.js';
import {firstWords, missedWords, updateWords} from '../../../renderer/hosted-words.js';

const HOUR = 3600 * 1000;
const at = (h, m = 0) => new Date(2026, 10, 2, h, m).getTime();
// A Mac that last searched at 3:00 with a 4-hour schedule: due at 7:00.
// Its update question was answered already (the wizard asked, or an earlier start): the moments below are tested on their own.
const ASKED = {moments: {update: '2026-12-15T00:00:00.000Z'}};
const base = (patch = {}) => ({setupDone: true, lastSearchAt: new Date(at(3)).toISOString(), schedule: {search: 4}, hostedSearch: ASKED, ...patch});
const fake = settings => {
  const store = {settings: () => settings, saveSettings: patch => { Object.assign(settings, patch); }};
  return store;
};

test('a check is missed when its time passed more than the grace before the app looked, with the due time', () => {
  assert.deepEqual(missedCheck(base(), at(7) + MISSED_GRACE_MS + 1), {at: at(7)});
  assert.equal(missedCheck(base(), at(7) + MISSED_GRACE_MS - 1), null, 'an awake Mac with the app open starts it within the tick: not missed');
  assert.equal(missedCheck(base(), at(6, 59)), null, 'not due yet');
});

test('nothing is missed in setup, without a first search, with searches only when asked, or when GitHub Always on runs them', () => {
  const late = at(12);
  for (const [name, patch] of [['setup', {setupDone: false}], ['no first search', {lastSearchAt: ''}], ['only when asked', {schedule: {search: 0}}], ['GitHub Always on', {cloud: {repo: 'me/jobs'}}]]) {
    assert.equal(missedCheck(base(patch), late), null, name);
  }
});

test('the offer opens once: found at start, shown, then never again, even for a later missed check', () => {
  const settings = base();
  const moments = createMoments(fake(settings), {available: () => true});
  assert.equal(moments.next(), null, 'nothing noted yet');
  moments.note(at(9));
  assert.deepEqual(moments.next(), {moment: 'missed', at: new Date(at(7)).toISOString()});
  moments.shown('missed', at(9));
  assert.ok(Date.parse(settings.hostedSearch.moments.missed) > 0, 'the owner of the state is settings.hostedSearch, next to skipped');
  assert.equal(moments.next(), null);
  moments.note(at(9) + 24 * HOUR);
  assert.equal(moments.next(), null, 'the same moment never comes back');
});

test('never when Always on is on, when the install cannot run it, or when Skip/Not now came earlier for another reason it may still open', () => {
  const run = (hostedSearch, available = true) => {
    const settings = base(hostedSearch ? {hostedSearch} : {});
    const moments = createMoments(fake(settings), {available: () => available});
    moments.note(at(9));
    return moments.next();
  };
  assert.equal(run({on: true}), null, 'already on');
  assert.equal(run(null, false), null, 'no in-house key: it could not run');
  assert.notEqual(run({skipped: true}), null, 'an earlier Skip does not block a different moment');
});

test('the catch-up search that runs a minute later does not cancel the offer: the check still did not run at its time', () => {
  const settings = base();
  const moments = createMoments(fake(settings), {available: () => true});
  moments.note(at(9));
  settings.lastSearchAt = new Date(at(9, 2)).toISOString();   // the catch-up search ran and finished
  assert.equal(moments.next()?.moment, 'missed');
});

test('a search that started on time and is still running is not a missed check (the Mac woke mid-search: lastSearchAt is written when it ends)', () => {
  let running = true;
  const moments = createMoments(fake(base()), {available: () => true, busy: () => running});
  moments.note(at(8));
  assert.equal(moments.next(), null);
  running = false;
  moments.note(at(9));
  assert.equal(moments.next()?.moment, 'missed', 'idle and still overdue: it did not run');
});

test('the words: the due time in the person\'s own clock, honest about asleep or off', () => {
  const words = missedWords(new Date(at(7)).toISOString());
  assert.equal(words.title, 'Your 7:00 check didn\'t run');
  assert.match(words.body, /asleep or off/);
  assert.ok(words.body.includes(`even when your ${process.platform === 'win32' ? 'PC' : 'Mac'} is off`));
  assert.equal(missedWords(new Date(at(14, 5)).toISOString()).title, 'Your 14:05 check didn\'t run');
});

test('the first search that ended is asked about once, also after a restart; a stopped first search and any later one are not', () => {
  const settings = {setupDone: true, hostedSearch: ASKED}, again = () => createMoments(fake(settings));
  const moments = again();
  moments.searched({trigger: 'first', stopped: true});
  assert.equal(moments.next(), null, 'stopped: nothing was found yet');
  moments.searched({trigger: 'you'});
  assert.equal(moments.next(), null, 'somebody who searched before this version is not a new user');
  settings.lastSearchAt = '2026-12-14T08:00:00.000Z';
  moments.searched({trigger: 'first'});
  assert.deepEqual(moments.next(), {moment: 'first', latest: true});
  assert.equal(again().next()?.moment, 'first', 'the app closed before it could show');
  settings.lastSearchAt = '2026-12-15T08:00:00.000Z';
  assert.deepEqual(again().next(), {moment: 'first', latest: false}, 'a later search changed the list: no number is said for the first one');
  again().shown('first');
  assert.equal(again().next(), null);
  again().searched({trigger: 'first'});
  assert.equal(again().next(), null, 'asked once for the install');
});

test('the first question is never asked while Always on is on or cannot run, and it goes before a missed check', () => {
  const settings = base({hostedSearch: {on: true}});
  const moments = createMoments(fake(settings));
  moments.note(at(9));
  moments.searched({trigger: 'first'});
  assert.equal(moments.next(), null);
  settings.hostedSearch = {...settings.hostedSearch, on: false};
  assert.equal(moments.next().moment, 'first');
  assert.equal(createMoments(fake(settings), {available: () => false}).next(), null);
});

// Owner, 15 Dec 2026: "a pop-up after the person's first search", "as easy/smooth/quick as possible": the count in one line, and one line saying what Turn on agrees to (that press is the yes).
test('the first question is light: the count, and what Turn on agrees to; it promises no form filling on our servers', () => {
  const words = firstWords({count: 24, latest: true});
  assert.match(words.body, /Found 24 matches\. Keep finding them while your computer is off\?/);
  assert.match(firstWords({count: 1, latest: true}).body, /Found 1 match\./);
  assert.doesNotMatch(firstWords({count: 24, latest: false}).body, /\d/, 'a later search changed the list: no number');
  assert.deepEqual(words.lines, ['Turning it on copies your profile to our servers, encrypted, and means you agree.']);
  for (const each of [words, updateWords()]) assert.doesNotMatch(JSON.stringify(each), /form|submit|appl(y|ies|ication)/i);
});

// Owner, 15 Dec 2026: "popup to be enabled on app update, for old installs" (asked via AskUserQuestion: "Yes, once (Recommended)").
test('an install set up before this version is asked once after the update; never after a Skip, never a new install, never twice', () => {
  const ask = hostedSearch => createMoments(fake({setupDone: true, ...(hostedSearch ? {hostedSearch} : {})})).next();
  assert.deepEqual(ask(null), {moment: 'update'}, 'an old install that never answered');
  assert.equal(ask({skipped: true}), null, 'Skip in the wizard, or turned off: an explicit no is never asked again');
  assert.equal(ask({on: true}), null, 'on already');
  assert.equal(ask(ASKED), null, 'asked once');
  const fresh = {setupDone: false};
  assert.equal(createMoments(fake(fresh)).next(), null, 'still in setup');
  fresh.setupDone = true;
  assert.equal(createMoments(fake(fresh)).next(), null, 'a new install (the app started during its setup) is asked after its first search, never "after the update"');
  const settings = {setupDone: true}, moments = createMoments(fake(settings));
  moments.shown('update');
  assert.equal(moments.next(), null, 'shown once: Not now or Escape never brings it back');
  const missed = base({hostedSearch: {}});
  const both = createMoments(fake(missed)); both.note(at(9));
  assert.equal(both.next().moment, 'missed', 'a missed check, when there is one, is the better moment to ask');
});

test('the first-search question never reaches someone who said no already (Skip, or turned it off)', () => {
  const settings = {setupDone: true, lastSearchAt: '2026-12-15T08:00:00.000Z', hostedSearch: {...ASKED, skipped: true}};
  const moments = createMoments(fake(settings));
  moments.searched({trigger: 'first'});
  assert.equal(moments.next(), null);
  settings.hostedSearch = {...settings.hostedSearch, skipped: false};
  assert.equal(createMoments(fake(settings)).next()?.moment, 'first', 'the same install without the no is asked');
});
