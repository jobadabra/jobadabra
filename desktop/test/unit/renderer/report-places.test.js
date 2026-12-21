// The report windows: which reasons each place offers, when a search brought little, and which rows ask "Something wrong?".
// Guard: privacy — a report window that promises less than it sends, or a button on the wrong row, breaks what the person agreed to.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import '../../../i18n/screens-pages.js';
import {t} from '../../../i18n/index.js';
import {broughtFew, endedBadly, placeOf} from '../../../renderer/report-places.js';

test('every place offers only words that exist', () => {
  for (const about of ['search', 'search-few', 'search-failed', 'application', 'application-end', 'jobs']) {
    const place = placeOf(about);
    for (const key of [place.title, place.ask, place.words, place.sent, ...place.chips.map(chip => chip[1])].filter(Boolean)) assert.notEqual(t(`pagesReport.${key}`), `pagesReport.${key}`, `${about}: ${key}`);
  }
  assert.deepEqual(placeOf('search-few').chips.map(chip => chip[0]), ['too-few', 'not-fit', 'missing-job']);
  assert.deepEqual(placeOf('jobs').chips, []);
});

test('few is nothing, or under this person\'s own median once there is one', () => {
  const runs = (...counts) => counts.map(count => ({ok: true, new: count}));
  assert.equal(broughtFew(runs(0)), true);
  assert.equal(broughtFew(runs(2, 10, 12)), false, 'two earlier searches say nothing yet');
  assert.equal(broughtFew(runs(2, 10, 12, 14)), true);
  assert.equal(broughtFew(runs(12, 10, 12, 14)), false);
  assert.equal(broughtFew([{ok: false, new: 0}]), false, 'a failed search has its own button');
});

test('only a dead end or our own failure asks "Something wrong?"', () => {
  for (const step of [['PostingClosed', {}], ['CancelRun', {}], ['Refused', {}], ['OpenBrowser', {ending: 'no-form'}]]) assert.equal(endedBadly(step), true, step[0]);
  for (const step of [['AnswerNamed', {question: 'Notice period'}], ['Apply', {}], ['SignIn', {}], null]) assert.equal(endedBadly(step), false, String(step?.[0]));
});
