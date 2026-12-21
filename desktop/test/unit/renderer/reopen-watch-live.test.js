// A form being reopened offers Watch live from the moment its page is open (A95, owner via coordinator 27, 22 Dec 2026). Pure card tests.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sessionCard} from '../../../renderer/live-card.js';

const reopening = {background: {state: 'queued', restored: true}};

test('a saved form being reopened offers no live view until its page is open', () => {
  const card = sessionCard(reopening);
  assert.equal(card.kind, 'waiting');
  assert.equal(card.live, false);
  assert.equal(card.probe, true, 'the drawer looks for the page while it reopens');
});

test('the moment its page is open the card offers the live view, still saying it reopens', () => {
  const card = sessionCard(reopening, {pageOpen: true});
  assert.equal(card.live, true);
  assert.equal(card.kind, 'waiting');
  assert.equal(card.title, sessionCard(reopening).title, 'the words do not change');
});

test('a queued job that is not a reopening never offers it', () => {
  const card = sessionCard({background: {state: 'queued'}}, {pageOpen: true});
  assert.equal(card.live, false);
  assert.ok(!card.probe);
});
