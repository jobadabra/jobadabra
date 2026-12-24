// Guard: safety — the review before Send (lib/review-answers.js, liveSubmit in lib/live-view-handlers.js): what is sent is what the person read, a correction goes only into a form that waits for
// their Send, a saved answer is told apart from the page's, and a failure leaves the computer as a code only. Fakes: no browser, no file.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReviewAnswers, savedRows} from '../../../lib/review-answers.js';
import {registerLiveViewHandlers} from '../../../lib/live-view-handlers.js';
import {FLOWS} from '../../../lib/flow-health.js';
import {changedSince} from '../../../ready-fill/form-answers.mjs';

const row = (label, value, extra = {}) => ({id: `page:${label}`, label, kind: 'text', value, readable: true, required: true, ...extra});
const ROWS = [row('Name', 'Ada Example'), row('Permit', 'Yes'), row('Level', '', {readable: false, shape: 'menu-input'}), row('Website', '', {required: false})];
function setup({rows = ROWS, address = 'ws://127.0.0.1:9/devtools/page/A', ready = true, put = {ok: true}, gate = null} = {}) {
  const told = [], problems = [], logs = [], edits = [], sets = [], backs = [], files = [], handles = new Map(), pressed = [];
  let now = rows;
  const cdp = {send: async () => ({}), on() {}, detach: async () => {}}, page = async () => { if (address === 'silent') throw new Error('busy'); return address; };
  const core = {readAnswers: async () => now, pageFacts: async () => ({left: now.filter(one => one.required && one.readable && !one.value)}), setFile: async (_, ask, file, {onSlot}) => { onSlot({slot: 'cv'}); return {ok: true}; }, changedSince, setAnswer: async (_, ask) => { sets.push(ask); await gate; return put; }};
  const review = createReviewAnswers({page, kept: () => ({answers: [{field: 'f1', label: 'name', answer: {value: 'Ada Example'}}, {field: 'f2', label: 'Phone', answer: {value: '+41 00'}}, {field: 'f3', label: 'Gone', answer: {value: ''}}]}),
    savedAt: () => 5, ready: () => ready, keepEdit: async id => edits.push(id), keepFile: (...kept) => files.push(kept), handBack: async id => { backs.push(id); return true; }, log: (...said) => logs.push(said), openCdp: async () => cdp, core,
    start: (flow, route) => ({step: () => {}, end: (outcome, reason) => told.push([flow, route, outcome, reason])}), report: said => problems.push(said)});
  registerLiveViewHandlers({storage: {path: name => name}, ipcMain: {handle: (name, fn) => handles.set(name, fn)}, toWindow() {}, page, openCdp: async () => cdp, review,
    submitControl: async (_, press) => (press ? press() : 'Submit'), core: {pageFacts: async () => ({left: []}), pressText: async (_, text) => { pressed.push(text); return {ok: true}; }}});
  return {review, told, problems, logs, edits, sets, pressed, backs, files, change: next => { now = next; }, call: (name, ...args) => handles.get(name)(null, ...args)};
}

test('the review shows the page\'s answers, an earlier step\'s as saved, and what is still open', async () => {
  const s = setup({rows: [...ROWS, row('Start date', '')]}), read = await s.call('reviewRead', 's1');
  assert.deepEqual([read.rows.length, read.open, read.savedAt], [5, ['Start date'], 5]);
  assert.deepEqual(read.saved.map(one => [one.label, one.value, one.saved]), [['Phone', '+41 00', true]], 'a question the open page asks is never shown from the saved copy');
  await s.review.read('s1');
  // Why-changed (23 Dec 2026, coordinator 27, owner: "Yes"): looking at a filled form is no send, so an answer that cannot be read is its own kind of problem, never a failed send.
  assert.deepEqual([s.told, s.problems], [[], [{key: 's1', signal: 'state', check: 'review-unread', code: 'menu-input'}]], 'told once, and no failed send');
  assert.ok(s.logs.some(([, , line]) => line?.kinds?.join() === 'menu-input required'), 'the log says which kind of field was unread');
  assert.ok(!/Ada|\+41/.test(JSON.stringify([s.logs, s.problems])), 'no answer in the log or the report');
});

// Owner's QA on 0.9.85 (#5117, part 3): the page of a form in Ready to send asked something new, and the form stayed there although it could not be sent.
test('a form in Ready to send whose page asks something new is theirs to finish again, with nothing pressed', async () => {
  const s = setup({rows: [row('Name', 'Ada Example')]});
  assert.deepEqual([(await s.call('reviewRead', 's1')).open, s.backs], [[], []], 'a complete form stays in Ready to send');
  s.change([row('Name', 'Ada Example'), row('Notice period', '')]);
  assert.deepEqual([(await s.call('reviewRead', 's1')).open, s.backs, s.pressed], [['Notice period'], ['s1'], []]);
  for (const other of [{ready: false, rows: [row('Notice period', '')]}, {address: 'silent'}, {address: null}]) {
    const kept = setup(other);
    await kept.review.read('s1');
    assert.deepEqual(kept.backs, [], 'a form that does not wait for Send, a silent page and a closed one change nothing');
  }
});

test('a read waits for the correction that is being typed, so a half-typed answer never sends the form back', async () => {
  let typed; const s = setup({rows: [row('Name', 'Ada Example')], gate: new Promise(done => { typed = done; })});
  const correction = s.review.set('s1', {id: 'page:Name', label: 'Name', value: 'Ada B.'});
  s.change([row('Name', '')]);   // the box is empty for a moment while it is typed again
  const reading = s.review.read('s1');
  await new Promise(done => setImmediate(done));
  s.change([row('Name', 'Ada B.')]); typed();
  await Promise.all([correction, reading]);
  assert.deepEqual(s.backs, []);
});

test('a closed page shows only the saved copy, and a page that does not answer shows nothing', async () => {
  const closed = await setup({address: null}).review.read('s1');
  assert.deepEqual([closed.closed, closed.rows, closed.saved.map(one => one.label)], [true, [], ['name', 'Phone']]);
  const busy = setup({address: 'silent'});
  assert.deepEqual([await busy.review.read('s1'), busy.told.map(one => one[3])], [{ok: false}, ['review-page-silent']]);
  assert.deepEqual(savedRows(null), []);
});

test('a correction goes into the form and its saved copy, only while the form waits for the person\'s Send', async () => {
  const s = setup();
  assert.deepEqual(await s.call('reviewSet', 's1', {id: 'page:Name', label: 'Name', value: 'Ada B.'}), {ok: true, open: [], needsYou: false});
  assert.deepEqual([s.sets, s.edits], [[{id: 'page:Name', label: 'Name', value: 'Ada B.'}], ['s1']]);
  const sent = setup({ready: false});
  assert.deepEqual([await sent.review.set('s1', {id: 'page:Name', label: 'Name', value: 'x'}), sent.sets], [{ok: false, why: 'not_ready'}, []]);
  const refused = setup({put: {ok: false, why: 'refused'}});
  assert.deepEqual([await refused.review.set('s1', {id: 'page:Name', label: 'Name', value: 'x'}), refused.edits, refused.told.map(one => one[3])], [{ok: false, why: 'refused'}, [], ['review-correction-refused']]);
});

test('a required answer emptied in the review makes the form the person\'s to finish; a chosen file goes in and is kept', async () => {
  const s = setup({rows: [row('Name', ''), ROWS[1]]});
  assert.deepEqual([await s.review.set('s1', {id: 'page:Name', label: 'Name', value: ''}), s.backs], [{ok: true, open: ['Name'], needsYou: true}, ['s1']]);
  const f = setup();
  assert.deepEqual([await f.review.setFile('s1', {id: 'page:CV', label: 'CV'}, '/tmp/new.pdf'), f.files, f.backs], [{ok: true, open: [], needsYou: false}, [['s1', {slot: 'cv'}, '/tmp/new.pdf']], []]);
  assert.deepEqual(await setup({ready: false}).review.setFile('s1', {}, '/tmp/new.pdf'), {ok: false, why: 'not_ready'});
});

test('Send presses only when the page still holds exactly what the person read', async () => {
  const s = setup();
  s.change([row('Name', 'Someone Else'), ...ROWS.slice(1), row('New question', '')]);
  assert.deepEqual(await s.call('liveSubmit', 's1', ROWS), {ok: false, changed: ['Name', 'New question']});
  s.change(null);
  assert.equal((await s.call('liveSubmit', 's1', ROWS)).ok, false, 'a page that cannot be read is not sent');
  assert.deepEqual(s.pressed, []);
  for (const none of [null, 'x', {}]) assert.equal((await s.call('liveSubmit', 's1', none)).ok, false, 'a Send from a review that showed no answers sends nothing');
  assert.deepEqual(s.pressed, []);
  s.change(ROWS);
  assert.deepEqual([await s.call('liveSubmit', 's1', ROWS), s.pressed], [{ok: true}, ['Submit']]);
});

test('every code the review reports is one flow health knows, so none leaves as "other"', async () => {
  for (const code of ['review-page-silent', 'review-no-answers', 'review-answer-unread', 'review-correction-refused', 'send-form-changed']) assert.ok(FLOWS.background.reasons.includes(code), code);
});

test('two corrections made at once run one after the other, so no answer is typed into the other\'s field', async () => {
  const trail = [], cdp = {send: async () => ({}), on() {}, detach: async () => {}};
  const slow = name => async () => { trail.push(`${name} start`); await new Promise(done => setTimeout(done, 15)); trail.push(`${name} end`); return {ok: true, value: name}; };
  const core = {readAnswers: async () => ROWS, pageFacts: async () => ({left: []}), changedSince, setAnswer: async (_, ask) => slow(ask.label)()};
  const review = createReviewAnswers({page: async () => 'ws://127.0.0.1:9/devtools/page/A', ready: () => true, openCdp: async () => cdp, core, start: () => ({step() {}, end() {}})});
  const [a, b] = await Promise.all([review.set('s1', {id: 'page:A', label: 'A', value: 'x'}), review.set('s1', {id: 'page:B', label: 'B', value: 'y'})]);
  assert.deepEqual(trail, ['A start', 'A end', 'B start', 'B end']);
  assert.deepEqual([a.ok, b.ok], [true, true]);
});

test('a Send made while a correction is on its way waits for it, and then sends nothing if it changed what was read', async () => {
  let release;
  const s = setup({gate: new Promise(done => { release = done; })}), trail = [];
  const first = s.call('reviewSet', 's1', {id: 'page:Name', label: 'Name', value: 'Other'}).then(() => trail.push('set'));
  const send = s.call('liveSubmit', 's1', ROWS).then(result => { trail.push('send'); return result; });
  await new Promise(done => setTimeout(done, 20));
  assert.deepEqual([trail, s.pressed], [[], []], 'the Send has not gone ahead of the correction');
  s.change([row('Name', 'Other'), ...ROWS.slice(1)]);
  release(); await first;
  assert.deepEqual(await send, {ok: false, changed: ['Name']});
  assert.deepEqual([trail, s.pressed], [['set', 'send'], []]);
});

test('an empty read is a problem only of a form that stands: not while it is coming back after a restart, nor once sent (A298, 24 Dec 2026)', async () => {
  const ends = [], cdp = {send: async () => ({}), on() {}, detach: async () => {}};
  const core = {readAnswers: async () => [], pageFacts: async () => ({left: []}), changedSince};
  const read = async stands => {
    const review = createReviewAnswers({page: async () => 'ws://127.0.0.1:9/devtools/page/A', stands: () => stands, openCdp: async () => cdp, core, start: () => ({step() {}, end: (...said) => ends.push(said)})});
    await review.read('s1');
    return review;
  };
  await read(false);
  assert.deepEqual(ends, []);
  const review = await read(true);
  assert.deepEqual(ends.splice(0), [['failed', 'review-no-answers']]);
  review.slow('s1'); review.slow('s1');
  assert.deepEqual(ends, [['ok', 'send-slow']], 'a slow Send that went out ends ok, once, and keeps its code');
  assert.ok(FLOWS.background.notes.includes('send-slow'));
});
