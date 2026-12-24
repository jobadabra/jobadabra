// Owner, 22 Dec 2026: "The saving decision should happen automatically". An answer typed in the drawer is saved for the next applications only when the app's own verdict on that question says reusable,
// sure of itself (not sensitive, not the person's own words, not this role's pay) and not marked Only this job; anything else, and any question never judged, stays with this application.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {keepAnswer, reusable} from '../../../lib/answer-keeping.js';
import {keyOf} from '../../../renderer/question-filter.js';

const verdict = (question, entry) => ({settings: () => ({questionVerdicts: {[keyOf(question)]: entry}})});
const SURE = {reuse: 'reusable', sensitive: false, person_only: false};

test('a reusable, sure, ordinary question is saved for next time; every other kind stays with this application', () => {
  const only = (question, entry) => reusable(verdict(question, entry), question);
  assert.equal(only('Notice period', SURE), true);
  assert.equal(only('Why this company?', {...SURE, reuse: 'one_job'}), false, 'one job\'s question');
  assert.equal(only('Gender', {...SURE, sensitive: true}), false, 'sensitive');
  assert.equal(only('I confirm I wrote this myself', {...SURE, person_only: true}), false, 'the person\'s own words');
  assert.equal(only('Expected salary for this role', {...SURE, marketPay: true}), false, 'this role\'s pay');
  assert.equal(only('Notice period', {...SURE, onlyJob: true}), false, 'the person said Only this job');
  assert.equal(only('I agree to the terms', {...SURE, reuse: 'consent'}), false, 'an agreement');
  assert.equal(reusable({settings: () => ({})}, 'Never judged'), false, 'not judged = not saved on a guess');
});

test('keepAnswer saves a reusable one through the saved-answer store and keeps the others in their own application, each with one log line without the answer', async () => {
  const lines = [], saved = [], mine = [];
  const storage = {settings: () => ({questionVerdicts: {[keyOf('Notice period')]: SURE, [keyOf('Why this company?')]: {...SURE, reuse: 'one_job'}}})};
  const deps = {remember: async (...args) => { saved.push(args.slice(0, 3)); return {ok: true}; }, forms: {answerMine: (...args) => { mine.push(args); return true; }}, log: (...args) => lines.push(args)};
  assert.deepEqual(await keepAnswer(storage, 'Notice period', 'One month', 's1', deps), {ok: true, saved: true});
  assert.deepEqual(await keepAnswer(storage, 'Why this company?', 'I like it', 's1', deps), {ok: true, saved: false, here: true});
  assert.deepEqual(saved, [[storage, 'Notice period', 'One month']]);
  assert.deepEqual(mine, [['s1', 'Why this company?', 'I like it']]);
  assert.equal(lines.length, 2);
  assert.doesNotMatch(JSON.stringify(lines), /One month|I like it|Notice period|Why this company/, 'a log line never carries the answer or the question words');
  assert.deepEqual(lines.map(line => line[2].scope), ['next', 'job']);
  assert.deepEqual(lines.map(line => line[2].why), [undefined, 'one job']);
});

test('a save that fails says so and keeps the answer in its own application', async () => {
  const storage = {settings: () => ({questionVerdicts: {[keyOf('Notice period')]: SURE}})}, mine = [];
  const deps = {remember: async () => ({ok: false, error: 'Notion: down'}), forms: {answerMine: (...args) => { mine.push(args); return true; }}, log: () => {}};
  assert.deepEqual(await keepAnswer(storage, 'Notice period', 'One month', 's1', deps), {ok: true, saved: false, here: true, error: 'Notion: down'});
  assert.equal(mine.length, 1);
});

test('a one-job answer that its form cannot hold says so (here: false), so nothing is lost at the refill', async () => {
  const storage = {settings: () => ({})}, deps = {remember: async () => ({ok: true}), forms: {answerMine: () => false}, log: () => {}};
  assert.deepEqual(await keepAnswer(storage, 'Why this company?', 'I like it', 's1', deps), {ok: true, saved: false, here: false});
  assert.deepEqual(await keepAnswer(storage, 'Why this company?', 'I like it', '', deps), {ok: true, saved: false, here: false});
});

test('the log line says why an answer is not saved for next time, in fixed words', async () => {
  const why = async (entry) => {
    const lines = [];
    const storage = {settings: () => ({questionVerdicts: entry ? {[keyOf('Q')]: entry} : {}})};
    await keepAnswer(storage, 'Q', 'a', 's1', {remember: async () => ({ok: true}), forms: {answerMine: () => true}, log: (...args) => lines.push(args)});
    return lines[0][2].why;
  };
  assert.equal(await why(null), 'not judged');
  assert.equal(await why({...SURE, reuse: 'one_job'}), 'one job');
  assert.equal(await why({...SURE, onlyJob: true}), 'one job');
  assert.equal(await why({...SURE, reuse: 'consent'}), 'consent');
  assert.equal(await why({...SURE, sensitive: true}), 'sensitive');
  assert.equal(await why({...SURE, person_only: true}), 'only the person');
  assert.equal(await why({...SURE, marketPay: true}), 'this role pay');
});

test('an office-days or declaration answer is kept in Your details: saved for next time and said so; an agreement or a private trait is never brought there', async () => {
  const run = async (entry, kind = 'declaration') => {
    const lines = [], brought = [];
    const storage = {settings: () => ({questionVerdicts: {[keyOf('Q')]: entry}})};
    const result = await keepAnswer(storage, 'Q', 'a', 's1', {remember: async () => ({ok: true}), forms: {answerMine: () => true}, declare: async () => { brought.push(1); return {kind}; }, log: (...args) => lines.push(args)});
    return {result, brought: brought.length, fields: lines[0][2]};
  };
  assert.deepEqual(await run({...SURE, person_only: true}), {result: {ok: true, saved: true}, brought: 1, fields: {scope: 'details', kind: 'declaration'}});
  assert.deepEqual((await run({...SURE, reuse: 'one_job'}, 'office_days')).fields, {scope: 'details', kind: 'office_days'});
  assert.deepEqual(await run({...SURE, reuse: 'one_job'}, 'none'), {result: {ok: true, saved: false, here: true}, brought: 1, fields: {scope: 'job', why: 'one job'}});
  assert.equal((await run({...SURE, reuse: 'consent'})).brought, 0);
  assert.equal((await run({...SURE, sensitive: true})).brought, 0);
});

// Why (#5285 review): "one job" was read before "sensitive", so a private question that was also one job reached the declarations AI.
test('a private question, or one never judged, is never brought to Your details, whatever the other verdict is', async () => {
  for (const entry of [{...SURE, reuse: 'one_job', sensitive: true}, {...SURE, person_only: true, sensitive: true}, {...SURE, marketPay: true, sensitive: true}, {...SURE, onlyJob: true, sensitive: true}, {reuse: 'one_job'}, null]) {
    let brought = 0;
    const storage = {settings: () => ({questionVerdicts: entry ? {[keyOf('Q')]: entry} : {}})};
    const result = await keepAnswer(storage, 'Q', 'a', 's1', {remember: async () => ({ok: true}), forms: {answerMine: () => true}, declare: async () => { brought++; return {kind: 'declaration'}; }, log: () => {}});
    assert.deepEqual([brought, result.saved], [0, false], JSON.stringify(entry));
  }
});

test('A334: a question never judged is judged once, then saved for next time; a busy AI leaves the answer with its application', async () => {
  const kept = {}, saved = [], asked = [], storage = {settings: () => ({questionVerdicts: kept})};
  const deps = {remember: async (...args) => { saved.push(args[1]); return {ok: true}; }, forms: {answerMine: () => true}, log: () => {}, judge: async question => { asked.push(question); kept[keyOf(question)] = SURE; }};
  assert.equal((await keepAnswer(storage, 'Years with Kubernetes', '6', 's1', deps)).saved, true);
  await keepAnswer(storage, 'Years with Kubernetes', '7', 's1', deps);
  assert.deepEqual([asked, saved], [['Years with Kubernetes'], ['Years with Kubernetes', 'Years with Kubernetes']]);
  assert.equal((await keepAnswer(storage, 'Another one', 'a', 's1', {...deps, judge: async () => { throw new Error('busy'); }})).saved, false);
});

test('A334: the answer is held with its job before the AI is asked, so a quit in between loses nothing', async () => {
  const order = [], deps = {remember: async () => ({ok: true}), forms: {answerMine: () => { order.push('held'); return true; }}, log: () => {}, judge: async () => { order.push('judged'); }};
  await keepAnswer({settings: () => ({questionVerdicts: {}})}, 'Years with Kubernetes', '6', 's1', deps);
  assert.deepEqual(order.slice(0, 2), ['held', 'judged']);
});

test('A334: "one job" said under older rules is judged again when the person answers; a current one, and the person\'s own "only this job", are not', async () => {
  const question = 'Outline your practical experience with Linux', answer = async (entry, busy = false) => {
    const kept = {[keyOf(question)]: entry}, asked = [], saved = [];
    await keepAnswer({settings: () => ({questionVerdicts: kept})}, question, 'Ten years', 's1', {remember: async () => { saved.push(1); return {ok: true}; }, forms: {answerMine: () => true}, log: () => {},
      judge: async () => { asked.push(1); if (busy) throw new Error('busy'); kept[keyOf(question)] = SURE; }});
    return [asked.length, saved.length];
  };
  const old = {...SURE, reuse: 'one_job', v: 8}, {v: current} = await versionNow();
  assert.deepEqual(await answer(old), [1, 1]);
  assert.deepEqual(await answer(old, true), [1, 0], 'a busy AI leaves it with its job');
  assert.deepEqual(await answer({...old, v: current}), [0, 0]);
  assert.deepEqual(await answer({...old, onlyJob: true}), [0, 0]);
});

test('A334: a verdict given to the cut question decides for the whole one, a private one too', () => {
  const whole = `${'Do you currently serve on any supervisory boards, advisory councils, or in comparable paid functions for any other companies'} or foundations?`, cut = whole.slice(0, 120);
  assert.equal(reusable(verdict(cut, SURE), whole), true);
  assert.equal(reusable(verdict(cut, {...SURE, sensitive: true}), whole), false);
});

// The version a verdict gets today, read from what ensure() writes.
async function versionNow() {
  const {ensure} = await import('../../../lib/question-verdicts.js');
  let saved = {};
  const client = {messages: {create: async () => ({content: [{type: 'text', text: JSON.stringify({verdicts: [{label: 'Languages', verdict: 'reusable'}]})}]})}};
  await ensure({settings: () => ({}), saveSettings: next => { saved = next.questionVerdicts; }}, ['Languages'], {ai: {client}});
  return Object.values(saved)[0];
}
