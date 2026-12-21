// Guard: safety — "nothing left the page" (A128) lets a form be filled again, so it is said only when every frame was read and none sent anything.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {frameTraffic, trafficOf} from '../../../../extension/press-traffic.js';

const frame = given => ({result: {fresh: false, listed: 5, statuses: [], page: 200, ...given}});
const left = (frames, expected = frames.length) => trafficOf(frames, {expected}).left;

test('nothing left: every frame was there before the press and sent nothing', () => {
  assert.deepEqual(trafficOf([frame(), frame()], {expected: 2}), {left: 'none', statuses: []});
});
test('a request, a hidden status or a new document is something', () => {
  assert.deepEqual(trafficOf([frame(), frame({statuses: [422]})], {expected: 2}), {left: 'some', statuses: [422]});
  assert.equal(left([frame({statuses: [0]})]), 'some');
  assert.deepEqual(trafficOf([frame({fresh: true, page: 500})], {expected: 1}), {left: 'some', statuses: [500]});
});
test('what could not be read is unknown, never nothing', () => {
  assert.equal(left([], 1), 'unknown');
  assert.equal(left([frame()], 2), 'unknown', 'a frame is missing');
  assert.equal(left([frame()], 0), 'unknown', 'the frames could not be counted');
  assert.equal(left([frame(), {result: null}]), 'unknown');
  assert.equal(left([frame({listed: 250})]), 'unknown', 'the browser stopped recording');
});

// One frame whose page clock says `age` ms and whose requests began `ages` ms ago, read 180 s after the press was noted.
function read(t, age, ages, sinceNoted = 180_000) {
  t.mock.method(performance, 'now', () => age);
  t.mock.method(Date, 'now', () => 1_000_000_000);
  t.mock.method(performance, 'getEntriesByType', kind => (kind === 'navigation' ? [{responseStatus: 200}] : ages.map(one => ({startTime: age - one, initiatorType: 'fetch', responseStatus: 200}))));
  return trafficOf([{result: frameTraffic(1_000_000_000 - sinceNoted, ['fetch'], 15_000)}], {expected: 1}).left;
}
test('a request the click itself sent, before the extension noted the press, is something', t => {
  assert.equal(read(t, 900_000, [183_000]), 'some');
});
test('what the page asked long before the press is not the press', t => {
  assert.equal(read(t, 900_000, [600_000]), 'none');
});
test('the page clock stood still in a sleep: a request of the press is still seen', t => {
  assert.equal(read(t, 900_000, [179_000]), 'some');
  // Asleep between the press and this look: 8 hours have passed, 3 minutes by the page's clock.
  assert.equal(read(t, 900_000, [180_000], 8 * 3_600_000), 'some');
});
