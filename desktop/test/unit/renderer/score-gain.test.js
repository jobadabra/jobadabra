// What tailoring does to a score, as every screen reads it (renderer/score-gain.js) and the Match tab draws it (renderer/job-drawer/score-made.js) (owner, 12 Dec 2026).
import '../../../i18n/screens-helpers.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {asked, ringGain, scoreGain} from '../../../renderer/score-gain.js';

install();
const {scoreMade} = await import('../../../renderer/job-drawer/score-made.js');
const need = (what, shown_in, weight = 'core') => ({what, weight, shown_in, evidence: ''});
const job = (fit, evidence, more = {}) => ({fit, fit_detail: {evidence}, ...more});

test('points to win before tailoring, points won after it, and nothing when there is nothing to say', () => {
  assert.deepEqual(scoreGain(job(75, {reachable: 83})), {possible: 8, to: 83});
  assert.deepEqual(scoreGain(job(83, {reachable: 83, before: 75})), {gained: 8, from: 75});
  assert.deepEqual(scoreGain(job(75, {reachable: 83, before: 75})), {possible: 8, to: 83}, 'a tailoring that won nothing leaves the points to win');
  for (const none of [job(83, {reachable: 83}), job(75, {reachable: 83}, {stale: true}), job(null, {reachable: 83}), {fit: 80}, {fit: 80, fit_detail: {}}, null]) assert.equal(scoreGain(none), null);
});

test('an application already sent: no points to win on the ring, the won ones stay, and the sum still adds up', () => {
  const sent = {status: 'applied'};
  assert.equal(ringGain(job(75, {reachable: 83}, sent)), null);
  assert.deepEqual(ringGain(job(83, {reachable: 83, before: 75}, sent)), {gained: 8, from: 75});
  const text = scoreMade(job(75, {reachable: 83, requirements: [need('On call', 'experience')]}, sent)).map(node => node.textContent).join(' ');
  assert.match(text, /Your fit83.*=Score75/);
  assert.doesNotMatch(text, /can take this/);
});

test('what the person can act on comes first, the weightiest first', () => {
  const list = [need('a', 'cv'), need('b', 'nowhere', 'nice'), need('c', 'nowhere'), need('d', 'experience')];
  assert.deepEqual(asked(job(75, {requirements: list})).map(item => item.what), ['d', 'c', 'b', 'a']);
});

test('the Match tab adds up: the fit, minus what the CV leaves out, is the score in the ring', () => {
  const text = scoreMade(job(75, {reachable: 83, requirements: [need('On call', 'experience'), need('Go', 'nowhere')]})).map(node => node.textContent).join(' ');
  assert.match(text, /Your fit83.*−Left out of your CV8.*=Score75/);
  assert.match(text, /Tailoring can take this to 83/);
  const nothing = scoreMade(job(75, {reachable: 83, before: 75, requirements: [need('On call', 'experience')]})).map(node => node.textContent).join(' ');
  assert.match(nothing, /Your fit83.*Left out of your CV8.*=Score75With your tailored CV/);
  const after = scoreMade(job(83, {reachable: 83, before: 75, requirements: [need('On call', 'cv')]})).map(node => node.textContent).join(' ');
  assert.match(after, /Before tailoring75.*\+From tailoring8=Score83/);
  assert.doesNotMatch(after, /can take this/);
});

test('an old score with experience-only evidence does not say that the CV left out nothing', () => {
  const cards = scoreMade(job(60, {reachable: 80, requirements: [need('On call', 'experience')]}, {stale: true}));
  assert.match(cards.at(-1).textContent, /On call.*Only in your experience/i);
  assert.match(cards[0].textContent, /Score60With your main CV/);
  assert.doesNotMatch(cards.map(card => card.textContent).join(' '), /Left out of your CV0|Nothing they ask for/);
});

test('zero deductions are shown only when the current evidence supports that claim', () => {
  const visible = job(80, {reachable: 80, requirements: [need('On call', 'cv')]});
  assert.match(scoreMade(visible)[0].textContent, /Left out of your CV0Nothing they ask for/);
  const uncertain = job(80, {reachable: 80, requirements: [need('On call', 'experience')]});
  assert.doesNotMatch(scoreMade(uncertain)[0].textContent, /Left out of your CV0|Nothing they ask for/);
});

test('a score made without a CV to look in draws nothing new; a long list shows five and the rest on a press', () => {
  assert.deepEqual(scoreMade({fit: 80, fit_detail: {gaps: 'Go'}}), []);
  const list = scoreMade(job(80, {reachable: 80, requirements: Array.from({length: 8}, (_, n) => need(`n${n}`, 'cv'))})).at(-1);
  assert.equal(list.querySelectorAll('.score-need').length, 5);
  list.querySelector('button').click();
  assert.equal(list.querySelectorAll('.score-need').length, 8);
});
