// Which answers of a fill only repeat the person's own data, and so teach nothing (owner, 23 Dec 2026).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { savedLines } from '../src/declared-facts.js';
import { isStated, ON_PAGE } from '../src/stated-answer.js';
import { AI_SOURCE } from '../../extension/answer-chain.js';

const lines = savedLines({ profile: '- Driving licence: category C', cvFacts: 'Surgical ward, 2019 to 2024', standard: '- Willing to travel: Yes, up to 20%\n- Preferred company size: 50 to 500 people (guess)\n- Night shifts: Yes, two a week (new)' });
const answer = (over) => ({ field: 'q', value: 'x', use: 'fill', confidence: 'high', fact: 'other_saved', source: 'Driving licence: category C', ...over });

test('an answer whose quoted line is in the Profile, the CV or a confirmed record repeats what we knew', () => {
  for (const source of ['Driving licence: category C', 'Surgical ward, 2019 to 2024', 'Willing to travel: Yes, up to 20%']) assert.equal(isStated(answer({ source }), lines), true, source);
  assert.equal(isStated({ computed: 'work_table', value: 'Yes' }, lines), true, 'read by the code from their own table');
});

test('the AI\'s word alone is no evidence: no line, a line nobody saved, our own unconfirmed line, a guess or an unsure answer', () => {
  for (const over of [{ source: '' }, { source: 'Forklift licence since 2015' }, { source: 'Preferred company size: 50 to 500 people' }, { source: 'Night shifts: Yes, two a week' }, { guess: true }, { fact: 'none' }, { confidence: 'medium' }, { use: 'propose' }]) {
    assert.equal(isStated(answer(over), lines), false, JSON.stringify(over));
  }
});

test('the tag the app looks for is the one the extension writes: apart, no fill would teach anything', () => assert.equal(ON_PAGE, AI_SOURCE));
