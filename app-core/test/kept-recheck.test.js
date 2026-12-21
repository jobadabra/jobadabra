// A restored form's answers (desktop/lib/kept-forms.js) come back with no AI, except a date or a number the meaning read never saw: it is asked once with the
// form's other questions (so start-date.js applyStart reads it), its verdict goes back to the kept form (onKeptChecked), and the next restore trusts it.
// Owner, 19 Dec 2026 (0.9.71 retest A06: a restored form brought back 2027-02-01 under "notice period"): "Re-check dates/numbers" + "Check once, then trust".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from '../src/index.js';

const URL_ = 'https://jobs.example.test/apply/7';
const FIELDS = [{ field: 'notice', label: 'Notice period', type: 'text' }, { field: 'first', label: 'First name', type: 'text' }, { field: 'years', label: 'Years of Python', type: 'text' }];

// The kept form as desktop/lib/kept-forms.js gives it: answers its fill never asked the meaning of carry `recheck`; markChecked stores the verdict and drops it.
function keptStore() {
  const kept = {
    notice: { field: 'notice', value: '2027-02-01', use: 'fill', confidence: 'high', recheck: true },
    first: { field: 'first', value: 'Ada', use: 'fill', confidence: 'high', recheck: true },
    years: { field: 'years', value: '6', use: 'fill', confidence: 'high', recheck: true },
  };
  return {
    kept,
    answersFor: (url, fields) => ({ answers: fields.filter((f) => kept[f.field]).map((f) => ({ ...kept[f.field], field: f.field })), rest: fields.filter((f) => !kept[f.field]) }),
    markChecked: (url, checked) => { for (const each of checked) kept[each.field] = { ...each.answer, field: each.field }; },
  };
}
function envWith(store, { ai = true, said = null } = {}) {
  const seen = [];
  const aiClient = { messages: { create: async (request) => {
    seen.push(request);
    return { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5, billing: 'subscription' }, content: [{ type: 'text', text: JSON.stringify({
      eligible: true, eligibility_note: '', pay_asks: [],
      answers: said || [{ field: 'notice', value: '2027-02-01', confidence: 'high', note: '', use: 'fill' }, { field: 'years', value: '6', confidence: 'high', note: '', use: 'fill' }],
      start_asks: [{ field: 'notice', kind: 'duration', notice: true, amount: 3, unit: 'month', month_end: false, date: '2027-02-01' }] }) }] };
  } } };
  return { seen, env: { EXTENSION_TOKEN: 'ext-secret', ...(ai ? { aiClient } : {}), PROFILE_TEXT: 'SRE', ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', store: { findJob: async () => null },
    nightAnswers: store.answersFor, onKeptChecked: store.markChecked } };
}
const ask = (env) => worker.fetch(new Request('https://bot.test/extension/answer', { method: 'POST',
  headers: { Authorization: 'Bearer ext-secret', 'content-type': 'application/json' }, body: JSON.stringify({ url: URL_, fields: FIELDS }) }), env, {});

test('a restored date under "notice period" is checked once and becomes a question; the next restore makes no AI call', async () => {
  const store = keptStore();
  const first = envWith(store);
  const body = await (await ask(first.env)).json();
  assert.equal(first.seen.length, 1, 'one AI call for the restored dates and numbers');
  const asked = JSON.stringify(first.seen[0].messages);
  assert.ok(asked.includes('notice') && asked.includes('years'), 'the date and the number are asked');
  assert.ok(!asked.includes('"first"'), 'a restored name is not asked again');
  const sent = JSON.parse(first.seen[0].messages[0].content.match(/<form_fields>\n(.*)\n<\/form_fields>/s)[1]);
  assert.deepEqual(sent.map((f) => [f.field, f.kept_value]), [['notice', '2027-02-01'], ['years', '6']], 'each value goes with its question, so a figure saved nowhere is not lost (Codex review on #4933)');
  const notice = body.answers.find((a) => a.field === 'notice');
  assert.equal(notice.value, '', 'a start date is no notice period: it is asked of the person');
  assert.notEqual(notice.use, 'fill', 'never typed: a question for the person in Needs you');
  assert.equal(body.answers.find((a) => a.field === 'first').value, 'Ada');
  assert.equal(store.kept.notice.recheck, undefined, 'the verdict went back to the kept form');
  assert.equal(store.kept.notice.value, '');

  const second = envWith(store);
  const again = await (await ask(second.env)).json();
  assert.equal(second.seen.length, 0, 'checked once, then trusted: no AI call');
  const noticeAgain = again.answers.find((a) => a.field === 'notice');
  assert.equal(noticeAgain.value, '', 'still a question for the person');
  assert.notEqual(noticeAgain.use, 'fill');
  assert.equal(again.answers.find((a) => a.field === 'years').value, '6', 'the same figure: the restored one kept, typed');
  assert.equal(again.answers.find((a) => a.field === 'years').use, 'fill');
});

test('with no AI the restored answers come back as kept, as before', async () => {
  const store = keptStore();
  const { seen, env } = envWith(store, { ai: false });
  const body = await (await ask(env)).json();
  assert.equal(seen.length, 0);
  assert.deepEqual(body.answers.map((a) => [a.field, a.value]), [['notice', '2027-02-01'], ['first', 'Ada'], ['years', '6']]);
  assert.equal(body.answers.some((a) => 'recheck' in a), false, 'the mark never reaches the page');
});

test('a failed check (a limit, a timeout) gives the restore back as it was, every kept answer, no error (review on #4933)', async () => {
  const store = keptStore();
  const { env } = envWith(store);
  env.aiClient = { messages: { create: async () => { throw Object.assign(new Error('The AI limit is reached.'), { aiLimit: true }); } } };
  const response = await ask(env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.answers.map((a) => [a.field, a.value]).sort(), [['first', 'Ada'], ['notice', '2027-02-01'], ['years', '6']]);
  assert.equal(store.kept.notice.recheck, true, 'not checked: asked again on the next restore');
});

test('the check judges the restored value, never replaces it: another value is only proposed; a question it left out keeps its value, unchecked (review on #4933)', async () => {
  const store = keptStore();
  const { env } = envWith(store, { said: [{ field: 'years', value: '5', confidence: 'high', note: '', use: 'fill' }] });
  const body = await (await ask(env)).json();
  const years = body.answers.find((a) => a.field === 'years');
  assert.equal(years.use, 'propose', 'the AI\'s other figure is a proposal for the person, never typed over theirs');
  assert.equal(years.value, '5');
  assert.deepEqual([store.kept.years.value, store.kept.years.use], ['6', 'propose'], 'the person\'s own 6 stays kept, only proposed from now on, never lost');
  const notice = body.answers.find((a) => a.field === 'notice');
  assert.deepEqual([notice.value, notice.use], ['2027-02-01', 'propose'], 'no verdict (left out, or a passed date cleared): the restored value is only proposed, never typed unconfirmed');
  assert.equal(store.kept.notice.recheck, true, 'and it is checked again next time');
});

test('the same value with a low-confidence proposal stays a proposal: the check\'s doubt is kept, not promoted to typing (Codex review on #4933)', async () => {
  const store = keptStore();
  const { env } = envWith(store, { said: [{ field: 'years', value: '6', confidence: 'low', note: 'the CV says 5', use: 'propose' }] });
  const body = await (await ask(env)).json();
  const years = body.answers.find((a) => a.field === 'years');
  assert.deepEqual([years.value, years.use], ['6', 'propose']);
  assert.deepEqual([store.kept.years.value, store.kept.years.use], ['6', 'propose']);
});

// 22 Dec 2026 (A153, met live on 0.9.88): a permit answer kept as left for the person ("Yes", held) was put to the table again; the table could not settle it and its empty answer replaced the "Yes" in the form.
test('a permit answer the table cannot settle again keeps the old answer as a proposal, never an empty value; the kept form is not marked as settled by the table', async () => {
  const { settleKept } = await import('../src/kept-recheck.js');
  const held = { field: 'p', value: 'Yes', use: 'propose', declares: 'none', permit: true, confidence: 'high' };
  const kept = { answers: [], rest: [], rechecked: [{ field: 'p', label: 'Do you have a valid work permit?', key: 'k1', replace: true }], held: [held] };
  const table = { field: 'p', value: '', use: 'propose', declares: 'held', category: 'knockout', confidence: 'low' };
  const out = settleKept(kept, [table]);
  assert.deepEqual([out.answers[0].value, out.answers[0].use], ['Yes', 'propose'], 'the page offers the old answer');
  assert.equal(out.checked[0].answer.value, 'Yes', 'the kept form keeps it too');
  assert.equal(out.checked[0].answer.computed, undefined, 'nobody worked it out: the table is asked again next time');
  const answered = settleKept(kept, [{ ...table, value: 'No', use: 'fill', computed: 'work_table', declares: 'settled' }]);
  assert.deepEqual([answered.answers[0].value, answered.checked[0].answer.value], ['No', 'No'], 'a table answer still replaces the old value');
});
