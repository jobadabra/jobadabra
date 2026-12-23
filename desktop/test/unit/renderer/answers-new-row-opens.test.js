// #3152 (the AI user agent, a replay on main: "a New learned question leaves the list empty", `TypeError: field is not a function` at application-answers.js:103):
// a New row has no inline answer control (its button opens the review drawer), so its chevron and its bar must not open it in place. Scenario: What we learned shows
// one New question; the person presses its chevron (or the bar). The list stays drawn and the row stays one line.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {knownCard, lineOf, lines, viewButton} from '../../known-page.js';
import {install} from '../../tiny-dom.js';

const body = install();
for (const id of ['questions', 'questions-count', 'questions-details', 'questions-error', 'questions-retry', 'questions-review', 'questions-manage', 'review-drawer-layer', 'review-panel']) {
  const node = globalThis.document.createElement('div');
  node.id = id;
  body.append(node);
}
globalThis.localStorage = {getItem: () => null, setItem: () => {}};
globalThis.window.pilot = new Proxy({
  textOutline: async name => ({ok: true, items: name === 'answers' ? [{id: 'h1', type: 'heading_2', text: 'Eligibility'}, {id: 'e1', type: 'bulleted_list_item', text: 'Authorised to work in Switzerland?: Yes, B permit'}] : [], store: 'sqlite', link: null}),
  openQuestions: async () => ({details: [], learned: [{key: 'q1', question: 'Will you need sponsorship?'}], letter: null, hidden: [], consent: 0}),
}, {get: (all, key) => all[key] || (() => null)});

const node = knownCard();
body.append(node);
await import('../../../renderer/pages/question-review.js');   // the drawer, loaded at start by the menu
const answers = await import('../../../renderer/pages/application-answers.js');
await answers.loadApplicationAnswers();
await new Promise(resolve => setTimeout(resolve, 20));   // the queue's own read (jobs-questions.js), then the redraw it triggers
const layer = () => globalThis.document.getElementById('review-drawer-layer');

test('a question to check has no editor of its own: its button and its line open the review drawer, and the list stays drawn', async () => {
  viewButton(node, 'check').click();
  for (const press of [line => line.node.children[4].click(), line => line.node.click()]) {
    layer().hidden = true;
    const before = lines(node).length;
    assert.ok(before >= 1, 'the line is on the page');
    press(lines(node)[0]);
    await new Promise(resolve => setTimeout(resolve, 30));   // the drawer module loads on the first press
    assert.equal(layer().hidden, false, 'the drawer opened');
    assert.equal(lines(node).length, before);
    assert.equal(node.querySelectorAll('.qa-edit').length, 0, 'no editor in place');
  }
});

test('an answered line still opens in place (the sibling case)', () => {
  viewButton(node, 'all').click();
  assert.equal(node.querySelectorAll('.qa-edit').length, 0, 'nothing is open yet');
  lineOf(node, /Authorised/).node.click();
  assert.equal(node.querySelectorAll('.qa-edit').length, 1);
});
