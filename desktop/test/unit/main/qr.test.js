// Guard: a phone can read the connect code: without it a change here could draw a code no camera reads, or put the code's secret in an error report (lib/qr.js).
// The three drawings were read back by Apple's own reader (CIDetector) on 24 Dec 2026, with 29 others up to 213 bytes. All texts are made up.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {qr} from '../../../lib/qr.js';

const made = length => Array.from({length}, (_, at) => String.fromCharCode(97 + (at * 7 + length) % 26)).join('');
const seen = text => createHash('sha256').update(qr(text).map(row => row.join('')).join('\n')).digest('hex').slice(0, 16);

test('the drawings are the ones that were read back', () => assert.deepEqual([14, 106, 213].map(length => seen(made(length))), ['b2981153771b46ae', '4c9180ca620d1246', '79362be49698464f']));
test('a connect code takes the smallest size that holds it', () => {
  assert.equal(qr(made(112)).length, 45);
  assert.equal(qr(made(14)).length, 21);
});
test('a text that is too long is refused without repeating it', () => assert.throws(() => qr(made(214)), error => !error.message.includes(made(214).slice(0, 8))));
