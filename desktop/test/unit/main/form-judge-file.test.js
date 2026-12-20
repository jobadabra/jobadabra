// Guard: safety — an application must never be sent without its CV: words the page wrote beside an upload field after our file went in are the form judge's to read, and only a clear "accepted" lets a form be ready.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {judgeForm} from '../../../lib/form-judge.js';

const READY = {answer: 'ready', blocked_kind: '', needs: '', needs_kind: '', step: 'final', next_control: '', submit_control: 'Send', bot_check: false, login_wall: false, account_to_create: false, confidence: 0.99};
const sketch = beside => ({controls: [{type: 'text', label: 'Name', required: true, state: 'filled'}, {type: 'file', label: 'Resume *', required: true, state: 'filled', ...(beside ? {beside} : {})}], buttons: ['Send'], texts: []});
/** One judgment with the model's answer stood in. -> {judged, asked: what the model was sent} */
async function judge(answer, beside) {
  let asked;
  const client = {messages: {create: async params => { asked = params; return {content: [{type: 'text', text: JSON.stringify(answer)}], stop_reason: 'end_turn'}; }}};
  return {judged: await judgeForm(client, sketch(beside)), asked};
}

test('only a file the judge calls accepted leaves the form ready; no word on it, or any other, hands the upload to the person', async () => {
  for (const file_state of ['too_large', 'wrong_type', 'refused', 'unsure', undefined, 'fine']) {
    const {judged} = await judge({...READY, file_state}, 'The file is too large.');
    assert.deepEqual([judged.answer, judged.needs, judged.needsKind, judged.submitControl], ['needs_person', 'Resume *', 'upload', ''], String(file_state));
  }
  const {judged} = await judge({...READY, file_state: 'accepted'}, 'Upload complete');
  assert.deepEqual([judged.answer, judged.submitControl, judged.fileState], ['ready', 'Send', 'accepted']);
});

test('the judge reads the page\'s words, and is asked about a file only when there are some', async () => {
  const spoken = (await judge(READY, 'Datei zu groß')).asked, quiet = (await judge(READY)).asked;
  assert.match(spoken.messages[0].content, /Resume \*.*Datei zu groß/);
  assert.ok(spoken.output_config.format.schema.required.includes('file_state'));
  assert.ok(!quiet.output_config.format.schema.required.includes('file_state'));
  assert.doesNotMatch(quiet.system, /file_state/);
  assert.equal((await judge(READY)).judged.answer, 'ready');
});
