// The owner's 0.9.71 retest, A01, registered by journeys.test.js: "Continue filling on a held form with one question left saves the answer for reuse and runs the same refill as Fill it
// again. It should write that one field on the current page, keep a one-off answer to this application" (owner, 18 Dec 2026, via coordinator 27: "fill only the newly answered fields into
// that same page and then go on"). The real store and controller; the hidden browser faked at its boundary (no browser, no AI call). Nothing is saved for reuse here (lib/held-answer.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {answerHeld} from '../lib/held-answer.js';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {pipelineStage} from '../renderer/pipeline-stage.js';
import {askedItems} from '../renderer/asked-items.js';

const url = 'https://jobs.example.test/lakeside', NOW = Date.parse('2026-12-18T10:00:00Z');
const proof = {answer: 'ready', step: 'final', requiredComplete: true, safe: true, submitControl: 'Send', signature: 'page-1', botCheck: false};
const ANSWER = [{label: 'Notice period', value: 'One month'}];

function world({held = true, takes = true, goesOn = true, answers = true, refuses = '', mode = 'fill'} = {}) {
  const app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map();
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return [];
    if (entity === 'events' && method === 'add') return {id: 'e1', ...args};
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const records = new Map();
  const terminals = {list: () => [...records.values()], byUrl: u => [...records.values()].filter(r => r.url === u && !r.outcome).pop() || null, record: id => records.get(id) || null,
    report: () => {}, remove: id => records.delete(id), startForm: given => (records.set(given.id, {...given, kind: 'form', status: 'running', outcome: ''}), records.get(given.id))};
  const calls = [];
  // The hidden browser, faked at its boundary (lib/background-browser.js): which sessions still have a tab, the extension writing each answer into its one field, then judging the page again.
  const browser = {ready: () => true, start: async () => ({owner: 'o1'}), closeSession: async () => true, wake: () => {},
    sessionsWithPage: async ids => { if (!answers) throw new Error('timed out'); return new Set(held ? ids : []); },
    answer: async (session, answers, {more = false} = {}) => { calls.push(['answer', session, answers, ...(more ? ['more'] : [])]); return answers.map(each => ({label: each.label, found: takes, ok: takes && each.label !== refuses, armed: false})); },
    goOn: async session => { calls.push(['goOn', session]); return goesOn; }};
  let ids = 0;
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => 'attempt'});
  const controller = createBackgroundApplyController({}, {store, uuid: () => `run${++ids}-xyz`, terminals, started: NOW - 1000, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {},
    config: () => ({mode, chosenAt: 'c1', ...(mode === 'auto' ? {autoConfirmedAt: 'confirmed-1'} : {})}), browser,
    reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  // The window's view of a run: its record with the store's state as the controller words it (background-apply-controller.js cache).
  const row = async () => {
    const state = await store.read(url), item = [...records.values()].find(each => each.id === state.session);
    return {...item, background: {mode: state.mode, state: state.state, reason: state.reason || '', readyAt: state.readyAt || 0, readyToSendAt: state.readyToSendAt || 0, pending: state.pending}};
  };
  return {store, controller, records, row, calls};
}

/** A Background form filled up to one question it could not answer: handed to the person on the page it holds. */
async function askedOne(w, mode = 'fill') {
  const first = await w.controller.enqueue([{url, title: 'Analyst', company: 'Lakeside Payments'}], mode);
  assert.equal(first.ok, true, first.error);
  const session = first.sessions[0];
  assert.equal((await w.store.claim(url, session, 'o1')).ok, true);
  await w.store.ready(url, session, 'o1', {...proof, answer: 'needs_person', safe: false});
  const item = await w.row();
  assert.deepEqual([item.background.state, item.background.reason], ['needs_user_handoff', 'incomplete_or_uncertain']);
  return item;
}

test('scenario: Continue filling on a held form writes its one answer into the same page and the run goes on there, to Ready to send', async () => {
  const w = world(), item = await askedOne(w);
  const result = await answerHeld(item, ANSWER, w.controller.heldParts);
  assert.deepEqual([result.ok, result.judged], [true, true]);
  assert.deepEqual(w.calls, [['answer', item.id, ANSWER], ['goOn', item.id]], 'the answer into its own page, then the page judged again: no new tab, no refill');
  assert.equal(w.records.size, 1, 'the same run: nothing queued again');
  const going = await w.store.read(url);
  assert.deepEqual([going.session, going.state, going.manualOverride, going.reason], [item.id, 'filling', false, '']);
  await w.store.ready(url, item.id, 'o1', {...proof, signature: 'page-2'});   // the extension's judge, after the answer went in
  assert.equal(pipelineStage(await w.row()), 'ready', 'Ready to send, on the same session');
});

test('only a question goes on in its page: a gone page, a bot check or an unconfirmed press is refused before anything is written', async () => {
  const gone = world({held: false}), item = await askedOne(gone);
  assert.deepEqual(await answerHeld(item, ANSWER, gone.controller.heldParts), {ok: false, gone: true}, 'a page that is gone: Fill it again, from its kept copy');
  assert.deepEqual(gone.calls, []);
  const w = world();
  for (const background of [{...item.background, state: 'manual_submit_required', reason: 'captcha_runtime'},
    {...item.background, reason: 'submission_outcome_unknown'}, {...item.background, reason: 'stopped'}]) {
    assert.deepEqual(await answerHeld({...item, background}, ANSWER, w.controller.heldParts), {ok: false, gone: true}, JSON.stringify(background));
  }
  assert.deepEqual(w.calls, [], 'nothing written, nothing judged');
});

test('a page that took no answer stays with the person as it was; one the extension could not take back is handed over again', async () => {
  const refused = world({takes: false}), item = await askedOne(refused);
  const result = await answerHeld(item, ANSWER, refused.controller.heldParts);
  assert.equal(result.ok, false);
  assert.deepEqual(refused.calls.map(([name]) => name), ['answer'], 'not judged again');
  assert.deepEqual([(await refused.store.read(url)).state, (await refused.store.read(url)).reason], ['needs_user_handoff', 'incomplete_or_uncertain']);
  const stuck = world({goesOn: false}), held = await askedOne(stuck);
  assert.deepEqual((await answerHeld(held, ANSWER, stuck.controller.heldParts)).judged, false);
  const back = await stuck.store.read(url);
  assert.deepEqual([back.state, back.reason, back.manualOverride], ['needs_user_handoff', 'incomplete_or_uncertain', true]);
});

// Codex on #4935: a browser that did not answer is not a gone page (gone saves every answer for reuse and fills again); a long answer is never cut.
test('a hidden browser that did not answer is busy, never gone; an answer past the cap is refused whole, never cut; a long one under it goes in whole', async () => {
  const busy = world({answers: false}), item = await askedOne(busy);
  assert.deepEqual(await answerHeld(item, ANSWER, busy.controller.heldParts), {ok: false, busy: true}, 'the page may still be open: no refill');
  assert.deepEqual([(await busy.store.read(url)).state, busy.records.size], ['needs_user_handoff', 1]);
  const w = world(), held = await askedOne(w), long = 'x'.repeat(4000);
  assert.deepEqual(await answerHeld(held, [{label: 'Why us', value: long + 'y'}], w.controller.heldParts), {ok: false, tooLong: true});
  assert.deepEqual(w.calls, [], 'nothing written');
  assert.equal((await answerHeld(held, [{label: 'Why us', value: long}], w.controller.heldParts)).ok, true);
  assert.equal(w.calls[0][2][0].value.length, 4000, 'the whole answer, as typed');
});

// Coordinator 27 / Codex on #4935: an answer one field refused is never dropped while the run goes on without it.
test('two answers, one refused: the run does not go on, the form stays with the person, and the result names the field that did not take it', async () => {
  const w = world({refuses: 'Salary'}), item = await askedOne(w);
  const result = await answerHeld(item, [...ANSWER, {label: 'Salary', value: '90000'}], w.controller.heldParts);
  assert.equal(result.ok, false);
  assert.deepEqual(result.written.filter(each => !each.ok).map(each => each.label), ['Salary']);
  assert.deepEqual(w.calls.map(([name]) => name), ['answer'], 'not judged again');
  const kept = await w.store.read(url);
  assert.deepEqual([kept.state, kept.reason], ['needs_user_handoff', 'incomplete_or_uncertain']);
});

// Codex on #4935: a form may ask more than ten questions (lib/review.js keeps up to 30 pending); none is dropped.
test('twelve answers all go in, and more than thirty are refused whole before anything is written', async () => {
  const w = world(), item = await askedOne(w);
  const twelve = Array.from({length: 12}, (_, i) => ({label: `Question ${i + 1}`, value: `Answer ${i + 1}`}));
  assert.equal((await answerHeld(item, twelve, w.controller.heldParts)).ok, true);
  assert.equal(w.calls[0][2].length, 12, 'every answer handed to the page');
  const many = world(), held = await askedOne(many);
  assert.deepEqual(await answerHeld(held, Array.from({length: 31}, (_, i) => ({label: `Q${i}`, value: 'x'})), many.controller.heldParts), {ok: false, tooMany: true});
  assert.deepEqual(many.calls, []);
});

// Owner, 19 Dec 2026 (asked in session fa: "Yes, carry on (Recommended)"): a Full automation question answered in place goes on with the item's own stamp; its Submit stays behind
// the one gate (store.reserve), never pressed by the answer itself. Guard: safety: without it an answer could send a form outside the Submit gate.
test('Full automation: an answer in place goes on with the item\'s own stamp, and the answer itself presses nothing', async () => {
  const w = world({mode: 'auto'}), item = await askedOne(w, 'auto');
  assert.equal(item.background.mode, 'auto');
  const result = await answerHeld(item, ANSWER, w.controller.heldParts);
  assert.deepEqual([result.ok, result.judged], [true, true]);
  assert.deepEqual(w.calls.map(([name]) => name), ['answer', 'goOn'], 'written and judged again: no press, no reservation');
  const going = await w.store.read(url);
  assert.deepEqual([going.mode, going.autoConfirmedAt, going.state, going.attempt || ''], ['auto', 'confirmed-1', 'filling', ''], 'the item keeps its own stamp; no attempt');
  const refused = await w.store.reserve(url, item.id, 'o1', {...proof, signature: going.signature || 'page-1'}, {auto: {waitMin: 0}});
  assert.equal(refused.submit, false, 'still filling: the gate refuses until a fresh judgment says ready');
});

test('scenario: with more questions left an answer is written and the form stays the person\'s; only the last one lets the run go on', async () => {
  for (const mode of ['fill', 'auto']) {
    const w = world({mode}), item = await askedOne(w, mode), SALARY = [{label: 'Salary', value: '85000'}];
    const before = await w.store.read(url);
    const first = await answerHeld(item, ANSWER, w.controller.heldParts, {more: true});
    assert.deepEqual([first.ok, first.more, first.judged], [true, true, false]);
    assert.deepEqual(await w.store.read(url), before, 'the hand-over and its reason are untouched');
    const last = await answerHeld(item, SALARY, w.controller.heldParts);
    assert.deepEqual([last.ok, last.judged], [true, true]);
    assert.deepEqual(w.calls, [['answer', item.id, ANSWER, 'more'], ['answer', item.id, SALARY], ['goOn', item.id]], 'one resume, one look at the page');
  }
});

test('scenario: two answers pressed at once go into the page one after the other', async () => {
  const w = world(), item = await askedOne(w), order = [];
  const parts = {...w.controller.heldParts, browser: () => ({...w.controller.heldParts.browser(), answer: async (_id, [one]) => {
    order.push(`start ${one.label}`); await new Promise(resolve => setImmediate(resolve)); order.push(`end ${one.label}`); return [{label: one.label, found: true, ok: true}]; }})};
  await Promise.all([answerHeld(item, ANSWER, parts, {more: true}), answerHeld(item, [{label: 'Salary', value: '85000'}], parts)]);
  assert.deepEqual(order, ['start Notice period', 'end Notice period', 'start Salary', 'end Salary']);
});

// 27, 19 Dec 2026: "an answer that makes a new required question appear -> it joins the list, nothing counts down". The last answer is the drawer's; whether anything is left is the page's fresh judge's.
test('scenario: the last answer opens a new required question: it is asked next, and Full automation counts nothing down', async () => {
  const w = world({mode: 'auto'}), item = await askedOne(w, 'auto');
  assert.equal((await answerHeld(item, ANSWER, w.controller.heldParts)).judged, true);
  await w.store.ready(url, item.id, 'o1', {...proof, answer: 'needs_person', requiredComplete: false, safe: false, signature: 'page-2'});   // the fresh judge: the answer opened another field
  const held = await w.store.read(url);
  assert.deepEqual([held.state, held.reason, held.dueAt || 0], ['needs_user_handoff', 'incomplete_or_uncertain', 0]);
  assert.equal(pipelineStage(await w.row()), 'needs');
  assert.deepEqual(askedItems({pending: ['When does your visa end?']}).map(one => one.label), ['When does your visa end?'], 'the page\'s new report is the whole list');
  assert.equal((await answerHeld(await w.row(), [{label: 'When does your visa end?', value: '2027'}], w.controller.heldParts)).judged, true, 'and it is answered in place too');
});

// The owner, 19 Dec 2026 ("Tick in the drawer"): the person's own tick, of the text they read, goes to that page's one checkbox, and Full automation goes on only after it (#5016).
test('scenario: Full automation held on an agreement goes on in the same page after the person ticks it in the drawer; a tick without its text writes nothing', async () => {
  const words = 'I certify that everything here is accurate.', tick = [{label: 'I certify', key: 'certify-1', tick: true, text: words}];
  const bare = world({mode: 'auto'}), first = await askedOne(bare, 'auto');
  assert.deepEqual(await answerHeld(first, [{label: 'I certify', key: 'certify-1', tick: true, text: ''}], bare.controller.heldParts), {ok: false, written: []}, 'a tick without the text the person read is no tick');
  assert.deepEqual(bare.calls, [], 'nothing written, nothing judged');
  const w = world({mode: 'auto'}), item = await askedOne(w, 'auto');
  const result = await answerHeld(item, tick, w.controller.heldParts);
  assert.deepEqual([result.ok, result.judged], [true, true]);
  assert.deepEqual(w.calls, [['answer', item.id, tick], ['goOn', item.id]], 'the tick into its own page, then the page judged again: the same run, no refill');
  assert.deepEqual([(await w.store.read(url)).state, w.records.size], ['filling', 1]);
});

// Owner, 21 Dec 2026, asked via AskUserQuestion with the pictures: "Yes, ship it (Recommended)": a several-choice question is answered in the drawer, exactly as the form's options.
test('scenario: the options picked of a several-choice question reach the held page as a list by the field\'s key, and the run goes on; with nothing picked nothing is written', async () => {
  const w = world(), item = await askedOne(w), picked = [{label: 'Tools', key: 'g-1', picks: ['Excel', 'Python (pandas, NumPy)']}];
  for (const nothing of [{label: 'Tools', key: 'g-1', picks: []}, {label: 'Tools', key: '', picks: ['Excel']}]) assert.deepEqual(await answerHeld(item, [nothing], w.controller.heldParts), {ok: false, written: []});
  assert.deepEqual(w.calls, []);
  const result = await answerHeld(item, picked, w.controller.heldParts);
  assert.deepEqual([result.ok, w.calls], [true, [['answer', item.id, picked], ['goOn', item.id]]]);
  const refusing = world({refuses: 'Tools'}), held = await askedOne(refusing);
  assert.equal((await answerHeld(held, picked, refusing.controller.heldParts)).ok, false);
  assert.equal((await refusing.store.read(url)).state, 'needs_user_handoff', 'a page that did not keep every pick: the form stays with the person');
});

// A258 (23 Dec 2026, seen live): a choice given in the drawer was gone after a restart. An answer the page took is saved there and then, also while other questions are still open: a crash leaves no quit to save it at.
test('scenario: A258 an answer the held page took is saved at once, also while the drawer still asks something else', async () => {
  for (const more of [true, false]) {
    const w = world(), item = await askedOne(w), kept = [];
    const keeper = {snap: async (saved, options) => { kept.push([saved.id, options.byPerson]); }};
    assert.equal((await answerHeld(item, ANSWER, {...w.controller.heldParts, keeper}, {more})).ok, true);
    assert.deepEqual(kept[0], [item.id, true], `more: ${more}`);
  }
});
