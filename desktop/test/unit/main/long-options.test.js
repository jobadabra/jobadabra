// A long dropdown stays whole past the answer call too: the pick of a menu's choice, and the choices a person is offered for a proposal.
// Why (31 Dec 2026): each cut a list at 60, so a country past the letter D was neither picked from a menu nor offered in the app.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {onState, report} from '../../../lib/review.js';
import {pickChoice} from '../../../lib/server-pages.js';

const NAMES = [...Array.from({length: 240}, (_, i) => `Country ${String(i).padStart(3, '0')}`), 'Guinea-Bissau', 'Guinea', 'Nigeria', 'Niger', 'Zimbabwe'];
const storage = {settings: () => ({}), readText: () => '', writeText: () => {}};

test('a menu choice past the sixtieth is picked when it is exactly the answer, and a look-alike is not', async () => {
  const pick = value => pickChoice(storage, {label: 'Country', value, options: NAMES}, {client: null});
  for (const name of ['Zimbabwe', 'Niger', 'Guinea']) assert.equal((await pick(name)).choice, name);
  assert.equal((await pick('Atlantis')).choice, '', 'a name the menu does not list is left to the person');
});

test('a proposal keeps every choice of a long dropdown', () => {
  const sessions = [{id: 'j1', url: 'https://jobs.example.test/1', title: 'SRE', company: 'Acme'}];
  const seen = [];
  onState(state => seen.push(state));
  const got = report(sessions, {url: 'https://jobs.example.test/1', session: 'j1', proposals: [{label: 'Country', value: 'Zimbabwe', key: 'country', options: NAMES}], choices: [{label: 'Country', options: NAMES}]});
  assert.equal(got.matched, 'j1');
  const state = seen.at(-1);
  assert.equal(state.proposals[0].options.length, NAMES.length);
  assert.equal(state.choices[0].options.length, NAMES.length);
});
