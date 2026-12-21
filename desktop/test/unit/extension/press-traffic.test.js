// Guard: safety — "nothing left the page" (A128) lets a form be filled again, so it is said only when every frame was read and none sent anything.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {trafficOf} from '../../../../extension/press-traffic.js';

const PRESS = 1000, frame = given => ({result: {born: 10, listed: 5, statuses: [], page: 200, ...given}});
const left = (frames, expected = frames.length) => trafficOf(frames, {expected, pressAt: PRESS}).left;

test('nothing left: every frame was there before the press and sent nothing', () => {
  assert.deepEqual(trafficOf([frame(), frame()], {expected: 2, pressAt: PRESS}), {left: 'none', statuses: []});
});
test('a request, a hidden status or a new document is something', () => {
  assert.deepEqual(trafficOf([frame(), frame({statuses: [422]})], {expected: 2, pressAt: PRESS}), {left: 'some', statuses: [422]});
  assert.equal(left([frame({statuses: [0]})]), 'some');
  assert.deepEqual(trafficOf([frame({born: 2000, page: 500})], {expected: 1, pressAt: PRESS}), {left: 'some', statuses: [500]});
});
test('what could not be read is unknown, never nothing', () => {
  assert.equal(left([], 1), 'unknown');
  assert.equal(left([frame()], 2), 'unknown', 'a frame is missing');
  assert.equal(left([frame()], 0), 'unknown', 'the frames could not be counted');
  assert.equal(left([frame(), {result: null}]), 'unknown');
  assert.equal(left([frame({listed: 250})]), 'unknown', 'the browser stopped recording');
});
