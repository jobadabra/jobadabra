// A run that ended before it filled anything: its Needs you row and its drawer say the same thing and offer the same way on (renderer/ending-words.js, next-step.js, live-card.js).
// Why (21 Dec 2026, seen live, via coordinator 27): one job's row said "Chrome paused its tab", then "Finish the fields that are left", while its drawer said "Jobadabra could not tell how to apply";
// a Background job whose form was never found said "Finish the fields that are left" in both.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {liveButtons, liveCard} from '../../../renderer/live-card.js';
import {buttonOf, lineOf, nextStep, sectionOf} from '../../../renderer/next-step.js';
import {STUCK} from '../../../lib/application-journey.js';

const chrome = stuck => ({id: stuck, kind: 'form', status: 'done', stuck});
const hidden = stuck => ({id: stuck, kind: 'form', status: 'done', stuck, background: {mode: 'fill', state: 'needs_user_handoff', reason: 'no_form'}});
const TITLES = {other: 'Jobadabra could not tell how to apply', 'no-form': "The extension can't reach this form", site_broken: 'The site is not answering', incomplete: 'The extension filled nothing here'};

test('a form in Chrome that ended with nothing filled: the row says the drawer\'s title, its button is the drawer\'s, and it never asks for fields', () => {
  for (const [stuck, title] of Object.entries(TITLES)) {
    const step = nextStep(chrome(stuck));
    assert.deepEqual([lineOf(step), buttonOf(step), sectionOf(step[0])], [title, 'Open in Chrome', 'restart'], stuck);
    assert.equal(nextStep(chrome(stuck), {gone: true})[0], 'ReopenForm', `${stuck}: its tab closed, the form is reopened, as its drawer says`);
  }
  const drawer = fs.readFileSync(new URL('../../../renderer/pages/session-next-step.js', import.meta.url), 'utf8');
  assert.match(drawer, /: endingTitle\(item\.stuck\)\)/, 'the drawer takes its title from the same words');
});

test('the endings with a step of their own keep it, and every ending has one', () => {
  const steps = Object.fromEntries(STUCK.map(stuck => [stuck, nextStep(chrome(stuck))[0]]));
  assert.deepEqual(steps, {account: 'MakeAccount', incomplete: 'OpenPage', 'no-form': 'OpenPage', email: 'ApplyByEmail', told: 'ReadPage', other: 'OpenPage', site_broken: 'OpenPage', ai_stopped: 'StartAgain'});
});

test('a Background job whose form was never found: row and drawer say how it ended and offer the person\'s own browser, no field to finish', () => {
  for (const stuck of ['site_broken', 'no-form', '']) {
    const item = hidden(stuck), step = nextStep(item, {left: 2}), card = liveCard(item.background, null, {note: 'Nothing was filled.', stuck});
    assert.equal(lineOf(step), TITLES[stuck || 'no-form']);
    assert.equal(card.title, lineOf(step), 'one text for both');
    assert.deepEqual([buttonOf(step), sectionOf(step[0]), liveButtons(card)], ['Open in my browser', 'restart', {row: ['openBrowser'], menu: ['skip']}]);
    assert.deepEqual([card.live, card.submit, card.note], [false, null, 'Nothing was filled.']);
  }
});
