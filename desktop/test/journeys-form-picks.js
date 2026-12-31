// Journey: a form's missed controls reach the usage report under their own words: a menu given up on, and which contact detail it was. Fixed words only; made-up rows.
// Why (31 Dec 2026, a person's two forms): "contact" could not say phone or website, and a stalled menu read "the pick never reached it". The pick itself: test/unit/extension/menu-stall.test.js.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cleanCard, fillCard} from '../../extension/fill-card.js';
import {applyCombos} from '../../extension/menu-reason.js';

test('a given-up menu and a missed website or phone are named in the report, never their values', () => {
  const trace = [
    {field: 'l', label: 'Location (City)', type: 'combobox', known: 'location', required: true, outcome: 'left', reason: 'dropdown that opens only on a real click'},
    {field: 'w', label: 'Website', type: 'text', known: 'website', required: true, outcome: 'left', reason: 'answer given, but the field did not take it'},
    {field: 'p', label: 'Phone', type: 'tel', known: 'phone', fact: 'contact', required: true, outcome: 'left', reason: 'answer given, but the field did not take it'},
  ];
  applyCombos(trace, [{label: 'Location (City)', picked: false, gaveUp: true, ms: 0}]);
  const card = cleanCard(fillCard({id: 'abcdefgh-1234-abcd', trace, form: trace, sent: [], startedAt: new Date(0)}));
  assert.deepEqual(card.causes, {menu_given_up: 1, not_taken: 2});
  assert.deepEqual(Object.keys(card.gaps).sort(), ['home_location:menu_given_up:gap', 'phone:not_taken:gap', 'website:not_taken:gap']);
  assert.doesNotMatch(JSON.stringify(card), /Location|Website|Phone/);
});
