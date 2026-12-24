// The new look at a limited form (extension/limit-look.js): 'none' needs the page's reader AND the AI; everything else is a check or unsure. No browser, no AI.
import assert from 'node:assert/strict';
import {test} from 'node:test';

globalThis.chrome ||= {runtime: {onMessage: {addListener() {}}}, storage: {local: {get: async () => ({}), set: async () => {}}, session: {get: async () => ({}), set: async () => {}}}};
const {checkLookAt} = await import('../../../../extension/limit-look.js');

const clean = {answer: 'needs_person', botCheck: false, loginWall: false};
async function look({facts = {check: false, badge: false}, answer = clean, sketch = {controls: [{}]}} = {}) {
  const asked = [];
  const said = await checkLookAt({id: 7}, {}, {facts: async () => facts, sketch: async () => sketch, ask: async body => { asked.push(body); if (answer instanceof Error) throw answer; return answer; }});
  return {said, asked};
}

test('no check only when the reader and the AI both find none; the AI is told of a proven corner badge', async () => {
  const plain = await look(), badge = await look({facts: {check: false, badge: true}});
  assert.deepEqual([plain.said, badge.said], ['none', 'none']);
  assert.deepEqual([plain.asked[0].sketch.cornerBadge, badge.asked[0].sketch.cornerBadge], [undefined, true]);
});

test('a box the reader finds is a check without asking the AI; one only the AI sees is a check too', async () => {
  const box = await look({facts: {check: true, badge: false}}), seen = await look({answer: {...clean, botCheck: true}});
  assert.deepEqual([box.said, box.asked.length, seen.said], ['check', 0, 'check']);
});

test('an unread page, no sketch, no answer, a word left out, a sign-in or a covered page is unsure, never none', async () => {
  const cases = [{facts: null}, {sketch: null}, {answer: null}, {answer: new Error('busy')}, {answer: {error: 'no AI'}}, {answer: {answer: 'ready', loginWall: false}}, {answer: {...clean, loginWall: true}}, {answer: {...clean, answer: 'blocked'}}];
  for (const given of cases) assert.equal((await look(given)).said, 'unsure', JSON.stringify(given));
});
