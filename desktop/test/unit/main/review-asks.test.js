// The open questions a form reports as it draws them (lib/review.js `asks`, from extension/page/open-asks.js): what the Applying drawer builds its controls and an agreement's text from.
// Guard: safety — an agreement cut short, or a list of choices with one missing, would have the person agree to or pick something else than the page shows.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../../../lib/review.js';

const sessions = [{id: 's1', url: 'https://jobs.example.com/acme/1', company: 'Acme', startedAt: '2026-12-19T00:00:00Z'}];
const asksOf = asks => {
  review._reset();
  let state;
  review.setReporter(heard => { state = heard; });
  review.report(sessions, {url: 'https://jobs.example.com/acme/1', session: 's1', left: 1, total: 2, watch: [], ...(asks === undefined ? {} : {asks})});
  return state.asks;
};
const ask = extra => ({key: 'a-1', label: 'Pick one', section: 'Your application', required: true, type: 'combobox', options: ['Yes', 'No'], multiple: false, agreement: false, ...extra});

test('rows keep their order, two with one label stay two, and only an agreement carries text and links', () => {
  const links = [{text: 'Policy', url: 'https://jobs.example.com/privacy'}, {text: 'Bad', url: 'javascript:alert(1)'}];
  const rows = asksOf([ask(), ask({key: 'a-2', text: 'never sent on', links}), ask({key: 'a-3', label: 'I agree', agreement: true, text: 'I agree to the Policy.', links})]);
  assert.deepEqual(rows[0], ask());
  assert.deepEqual([rows[1].key, 'text' in rows[1], 'links' in rows[1]], ['a-2', false, false]);
  assert.deepEqual([rows[2].text, rows[2].links], ['I agree to the Policy.', [links[0]]]);
});

test('a text or a list past its cap is dropped whole, never cut', () => {
  const [row] = asksOf([ask({agreement: true, text: 'x'.repeat(8001), options: ['Yes', 'n'.repeat(501)]})]);
  assert.deepEqual([row.text, row.options], ['', []]);
});

test('an older extension that sends none leaves an empty list', () => assert.deepEqual(asksOf(undefined), []));

test('only a list the page can set and read back is marked pickable', () => {
  const [picked, loose] = asksOf([ask({multiple: true, pickable: true}), ask({key: 'a-2', multiple: true, pickable: 'yes'})]);
  assert.deepEqual([picked.pickable, 'pickable' in loose], [true, false]);
});

// 22 Dec 2026, seen live: this cleaner dropped `chooseable` (open-asks.js, #5182), so the drawer never drew the choice and a consent kept "Open in form". The row the page
// reports goes through here before the drawer sees it: what decides the control must survive.
test('an agreement the page can press option by option reaches the drawer as a choice', async () => {
  const [row] = asksOf([ask({type: 'radio', options: ['I agree', 'No, I do not agree'], agreement: true, chooseable: true, text: 'Data Consent\nI agree\nNo, I do not agree'})]);
  assert.equal(row.chooseable, true);
  const {askedItems} = await import('../../../renderer/asked-items.js');
  const [item] = askedItems({pending: ['Pick one'], manual: ['Pick one'], asks: [row]});
  assert.deepEqual([item.kind, item.consent, item.options], ['choice', true, ['I agree', 'No, I do not agree']]);
});
