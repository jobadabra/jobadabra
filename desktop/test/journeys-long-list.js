// J: a form with a whole country list: the person's country, past the sixtieth, is picked from the menu and offered in the app.
// Why (31 Dec 2026, met in a recorded run): a list was cut at 60, so a country past the letter D was neither picked nor offered.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {onState, report} from '../lib/review.js';
import {pickChoice} from '../lib/server-pages.js';
import {onChoices, pickProposal} from '../renderer/proposal-pick.js';

const NAMES = [...Array.from({length: 240}, (_, i) => `Country ${String(i).padStart(3, '0')}`), 'Guinea-Bissau', 'Guinea', 'Nigeria', 'Niger', 'Zimbabwe'];
const storage = {settings: () => ({}), readText: () => '', writeText: () => {}};

test('J: a menu choice past the sixtieth is picked when it is exactly the answer, and a look-alike is not', async () => {
  const pick = value => pickChoice(storage, {label: 'Country', value, options: NAMES}, {client: null});
  for (const name of ['Zimbabwe', 'Niger', 'Guinea']) assert.equal((await pick(name)).choice, name);
  assert.equal((await pick('Atlantis')).choice, '', 'a name the menu does not list is left to the person');
});

test('J: a proposal keeps every choice of a long dropdown', () => {
  const sessions = [{id: 'j1', url: 'https://jobs.example.test/1', title: 'SRE', company: 'Acme'}];
  const seen = [];
  onState(state => seen.push(state));
  const got = report(sessions, {url: 'https://jobs.example.test/1', session: 'j1', proposals: [{label: 'Country', value: 'Zimbabwe', key: 'country', options: NAMES}], choices: [{label: 'Country', options: NAMES}]});
  assert.equal(got.matched, 'j1');
  const state = seen.at(-1);
  assert.equal(state.proposals[0].options.length, NAMES.length);
  assert.equal(state.choices[0].options.length, NAMES.length);
});

test('J: 251 countries, "Switzerland" proposed: the card shows it chosen, with no second ask of the AI', () => {
  const countries = [...Array.from({length: 250}, (_, i) => `Country ${String(i).padStart(3, '0')}`), 'Switzerland'];
  const seen = [];
  onState(state => seen.push(state));
  report([{id: 'j2', url: 'https://jobs.example.test/2', title: 'SRE', company: 'Acme'}],
    {url: 'https://jobs.example.test/2', session: 'j2', proposals: [{label: 'Location', value: 'Switzerland', key: 'location', options: countries}]});
  const card = onChoices(pickProposal({label: 'Location', proposals: seen.at(-1).proposals}));
  assert.equal(card.value, 'Switzerland');
  assert.equal(card.waiting, undefined, 'nothing is left to ask');
});
