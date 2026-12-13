// The Locations card's first question (owner, 14 Dec 2026: "Location should start with Remote: Yes/No... "My country" can be removed as the user can specify in the first flow"): the saved words
// as a mode and picks, older words as the new choices, one spelling on save, and a region typed as a place read as the remote pick it means.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {countryOptions} from '../../../renderer/countries.js';
import {regionPick, remoteChoiceOf, remoteWordsOf, withPick, withRegion} from '../../../renderer/remote-word.js';

test('saved words read as the engine reads them (tests/unit/sources/test_remote_from.py), older ones included', () => {
  const rows = [[['No'], 'onsite', []], [['none'], 'onsite', []], [['Nein'], 'onsite', []], [['Yes'], 'both', []], [['Country'], 'both', ['Country']], [['yes', 'country'], 'both', ['Country']],
    [['Country', 'None'], 'onsite', []], [['Europe'], 'both', ['Europe']], [['EMEA'], 'both', ['Europe']], [['Portugal'], 'both', ['Portugal']],
    [['Remote only', 'US', 'Switzerland'], 'remote', ['United States', 'Switzerland']], [['Remote only', 'Anywhere'], 'remote', []], [['Remote only'], 'remote', []]];
  for (const [said, mode, from] of rows) assert.deepEqual(remoteChoiceOf(said), {mode, from}, JSON.stringify(said));
  for (const nothing of [[], [''], ['Elsewhere'], 'No', undefined]) assert.equal(remoteChoiceOf(nothing), null, JSON.stringify(nothing));
});

test('a choice is saved in one spelling and reads back the same', () => {
  for (const choice of [{mode: 'onsite', from: []}, {mode: 'both', from: []}, {mode: 'both', from: ['Europe', 'Canada']}, {mode: 'remote', from: []}, {mode: 'remote', from: ['Moldova']}, {mode: 'remote', from: ['Country']}, {mode: 'both', from: ['Country', 'Europe']}]) {
    assert.deepEqual(remoteChoiceOf(remoteWordsOf(choice)), choice);
  }
  assert.deepEqual(remoteWordsOf({mode: 'remote', from: ['Europe']}), ['Remote only', 'Europe']);
});

test('picks add up, and the last one gone means anywhere', () => {
  const one = withPick({mode: 'both', from: []}, 'Europe'), two = withPick(one, 'Canada');
  assert.deepEqual(two.from, ['Europe', 'Canada']);
  assert.deepEqual(withPick(withPick(two, 'Europe'), 'Canada'), {mode: 'both', from: []});
});

test('every country of the list is a pick, named in the person\'s language', () => {
  for (const {value} of countryOptions('en')) assert.deepEqual(remoteChoiceOf([value])?.from, [value], value);
  assert.equal(countryOptions('de').find(option => option.value === 'Switzerland').text, 'Schweiz');
});

test('a region typed as a place is the remote pick it means; a real place is not', () => {
  for (const word of ['Emea', 'europe', 'EU', 'Remote Europe', 'remote (EU)']) assert.equal(regionPick(word), 'Europe', word);
  for (const word of ['Worldwide', 'anywhere']) assert.equal(regionPick(word), '', word);
  for (const word of ['Chisinau', 'Moldova', 'US', 'Uster', '']) assert.equal(regionPick(word), null, word);
  assert.deepEqual(withRegion({mode: 'onsite', from: []}, 'Europe'), {mode: 'both', from: ['Europe']});
  assert.deepEqual(withRegion({mode: 'remote', from: ['Moldova']}, ''), {mode: 'remote', from: []});
});
