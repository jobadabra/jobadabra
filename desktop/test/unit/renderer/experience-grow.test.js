// Guard: data — Profile → Experience's three cards (renderer/pages/experience-grow.js; owner, 12 Dec 2026, "Ship as shown"): nothing is saved before the person has seen it as a line,
// only the lines left in are saved, "No" saves nothing, and only the person's own technologies can be taken out.
import '../../../i18n/screens-pages.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
// Why (fx, 3 Nov 2026): importing a renderer page can start timers; unref-ed so the test process exits (see test/unit/renderer/cv-replace.test.js).
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
globalThis.window.pilot = new Proxy({}, {get: () => async () => null});
const {askedCard, bestAsks, techCard, technologies, tellCard} = await import('../../../renderer/pages/experience-grow.js');
const settle = () => new Promise(resolve => { setImmediate(resolve); });
const node = () => globalThis.document.createElement('div');
const button = (root, name) => root.querySelectorAll('button').find(each => each.textContent.trim() === name);
const FACTS = [{kind: 'bullet', text: 'Ran on-call.', job: 0, role: 0, where: 'SRE · Acme'}, {kind: 'skill', text: 'Go', job: -1, role: -1, where: ''}];

function tell({facts = FACTS, read = {ok: true, facts}, save = {ok: true}} = {}) {
  const body = node(), saves = [], shown = [];
  globalThis.window.pilot = {experienceTell: async () => read, experienceSaveFacts: async lines => { saves.push(lines); return save; }};
  tellCard(body, {saved: view => shown.push(view)});
  const box = body.querySelector('textarea');
  return {body, saves, shown, box, press: async name => { button(body, name).click(); await settle(); await settle(); }};
}

test('each new line is shown before it is saved; a line left out is not saved', async () => {
  const c = tell();
  c.box.value = 'I ran on-call and used Go';
  await c.press('Add to my Experience');
  assert.equal(c.saves.length, 0);
  for (const words of [/Ran on-call\./, /SRE · Acme/, /A technology or skill/]) assert.match(c.body.textContent, words);
  await c.press('Leave out');
  await c.press('Save 1 line');
  assert.deepEqual(c.saves, [[FACTS[1]]]);
  assert.equal(c.shown.length, 1);
  assert.equal(c.box.value, '');
});

test('nothing new is said; a failure keeps the words; so does coming back to the tab', async () => {
  const nothing = tell({facts: []});
  nothing.box.value = 'I ran incidents';
  await nothing.press('Add to my Experience');
  assert.match(nothing.body.textContent, /Nothing new in this/);
  const failed = tell({read: {ok: false, error: 'The AI is busy'}});
  failed.box.value = 'I used Go';
  await failed.press('Add to my Experience');
  assert.match(failed.body.textContent, /The AI is busy/);
  tellCard(failed.body, {saved: () => {}});
  assert.equal(failed.body.querySelector('textarea').value, 'I used Go');
});

test('a failed save keeps the lines, to press Save again', async () => {
  const c = tell({save: {ok: false, error: 'Disk full'}});
  c.box.value = 'I used Go';
  await c.press('Add to my Experience');
  await c.press('Save 2 lines');
  assert.match(c.body.textContent, /Disk full/);
  assert.equal(button(c.body, 'Save 2 lines').disabled, false);
  assert.equal(c.shown.length, 0);
});

test('what jobs ask for: I know this is saved, No only leaves the list, and an empty card is hidden', async () => {
  const panel = node(), body = node(), answers = [], shown = [];
  globalThis.window.pilot = {experienceAnswer: async (...args) => { answers.push(args); return {ok: true}; }};
  askedCard(panel, body, {total: 60, items: [{name: 'Go', jobs: 14}, {name: 'Azure', jobs: 9}]}, {saved: view => shown.push(view)});
  assert.equal(panel.dataset.wanted, '1');
  assert.match(body.textContent, /In 14 of your 60 best jobs/);
  button(body, 'I know this').click(); await settle();
  assert.equal(shown.length, 1);
  button(body, 'No').click(); await settle();
  assert.deepEqual(answers, [['Go', true], ['Azure', false]]);
  assert.equal(shown.length, 1);
  assert.equal(panel.dataset.wanted, '0');
});

test('the best jobs, best first: the posting\'s skills and what the score found nowhere, never what the CV already shows', () => {
  const asks = bestAsks([{fit: 75, skills: ['Go']}, {fit: 40, skills: ['PHP']}, {fit: 90, skills: [], fit_detail: {evidence: {requirements: [{what: 'Kafka', shown_in: 'nowhere'}, {what: 'AWS', shown_in: 'cv'}]}}}, {fit: 80}]);
  assert.deepEqual(asks, [['Kafka'], ['Go']]);
});

test('technologies are listed once; only the person\'s own can be taken out', () => {
  const view = {main: {skills: 'AWS, Terraform'}, extraSkills: 'Spark, aws', added: [{id: 'a1', kind: 'skill', text: 'Kafka'}, {id: 'a2', kind: 'correction', text: 'Python: 3 years'}]};
  assert.deepEqual(technologies(view).map(item => item.text), ['AWS', 'Terraform', 'Spark', 'Kafka']);
  const removed = [], body = node();
  techCard(node(), body, view, {saved: () => {}, remove: id => removed.push(id)});
  const crosses = body.querySelectorAll('button').filter(each => each.textContent === '×');
  assert.equal(crosses.length, 1);
  crosses[0].click();
  assert.deepEqual(removed, ['a1']);
});

test('a technology typed is saved at once, a list as several; the field stays open for the next one', async () => {
  const said = node();
  said.id = 'exp-tech-message';
  globalThis.document.body.append(said);
  const body = node(), panel = node(), added = [], view = {main: {skills: 'AWS'}, extraSkills: '', added: []};
  globalThis.window.pilot = {experienceAddSkills: async typed => { added.push(typed); return {ok: true, ...view, added: typed.map(text => ({id: text, kind: 'skill', text}))}; }};
  const draw = now => techCard(panel, body, now, {saved: draw, remove: () => {}});
  draw(view);
  button(body, 'Add technologies').click();
  const input = body.querySelector('input');
  input.value = 'Kafka, Go';
  input.dispatch('change');
  await settle();
  assert.deepEqual(added, [['Kafka', 'Go']]);
  assert.match(body.textContent, /AWS.*Kafka.*Go/);
  assert.ok(body.querySelector('input'), 'still open');
});

test('when one line cannot be saved, the saved ones leave the card and that one stays with the reason', async () => {
  const c = tell({save: {ok: true, failed: [{fact: FACTS[0], error: 'That role is not in your main CV.'}]}});
  c.box.value = 'I ran on-call and used Go';
  await c.press('Add to my Experience');
  await c.press('Save 2 lines');
  assert.equal(c.shown.length, 1, 'the page shows what was saved');
  assert.match(c.body.textContent, /That role is not in your main CV/);
  assert.equal(button(c.body, 'Save 1 line').disabled, false);
  assert.equal(c.box.value, 'I ran on-call and used Go');
});
