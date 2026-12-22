// Guard: safety — what the person typed or cleared on a hidden form is kept as theirs, given back for their own job only, and Full automation never sends a page that holds something else.
// The page's side, the order of the sources: app-core/test/fill-person-wins.test.js (a real DOM).
// Why (20 Dec 2026, the 70% test; coordinator 27: "what the person typed, changed, ticked or cleared wins over everything"): Fill it again typed the kit's answer over an edit and into a cleared field.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import {theirsOf} from '../../../lib/kept-theirs.js';
import {sessionTabUrl} from '../../../lib/session-tab.js';

const JOB = 'https://jobs.example.test/role-1', PAGE = sessionTabUrl(JOB, 's1');
const HELD = {id: 's1', url: JOB, background: {state: 'ready_for_review'}}, FILLING = {...HELD, background: {state: 'filling'}};
const LABELS = {notice: 'Notice period', company: 'Current company', email: 'Email'}, FILLED = {notice: '3 months', company: 'Acme', email: 'ada@example.test'};
// `gone`: the fields the person emptied by hand, as the page says it (live.mjs `emptied`; the real page and real keys: integration/extension/emptied-by-hand.test.mjs).
const read = (values, gone = []) => ({url: PAGE, snapshot: {fields: Object.entries(values).map(([id, value]) => ({id, type: 'text', label: LABELS[id], value, ...(gone.includes(id) ? {emptied: true} : {})})), files: []}});

// A form filled once and kept, as it stands when the app hands it to the person.
async function rig(t, first = FILLED) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'person-wins-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  let page = first, gone = [];
  const kept = createKeptForms(dir, {now: () => 1000}), answer = async () => page && read(page, gone);
  const keeper = createFormKeeper({kept, page: async () => 'ws://held', send: async () => {}, read: answer, readEdit: answer, editMs: 1});
  await keeper.snap(FILLING);
  const theirs = () => Object.fromEntries((kept.theirsFor(JOB)?.values || []).filter(each => each.mine || each.cleared).map(each => [each.field, each.cleared ? 'cleared' : each.value]));
  const hand = values => { page = {...page, ...values}; gone = Object.keys(page).filter(id => page[id] === '' && (id in values || gone.includes(id))); };   // the person's own keys
  return {dir, kept, keeper, theirs, file: path.join(dir, 's1.json'), shows: values => { page = {...page, ...values}; }, only: values => { page = values; }, hand, edit: async values => { hand(values); await keeper.keepEdit('s1', () => HELD); }};
}

test('an edit and a clear in the live view are theirs; what the fill typed is not', async t => {
  const r = await rig(t);
  assert.deepEqual(r.theirs(), {}, 'a fill alone makes nothing theirs');
  await r.edit({notice: '2 months', company: ''});
  assert.deepEqual(r.theirs(), {notice: '2 months', company: 'cleared'});
  assert.equal(r.kept.theirsFor(`${JOB}?role=other`), null, 'never another job');
  await r.edit({company: 'Beta AG'});
  assert.deepEqual(r.theirs(), {notice: '2 months', company: 'Beta AG'}, 'a field filled again by hand is no longer cleared');
});

test('a clear alone is kept, and a field nobody ever filled is not called cleared', async t => {
  const r = await rig(t, {...FILLED, email: ''});
  await r.edit({company: ''});
  assert.deepEqual(r.theirs(), {company: 'cleared'});
});

test('what they type into an empty field is theirs; a field first seen already filled may be our own late fill and is not', async t => {
  const r = await rig(t, {notice: '3 months', company: ''});
  await r.edit({company: 'Beta AG', email: 'ada@example.test'});
  assert.deepEqual(r.theirs(), {company: 'Beta AG'});
  assert.equal(r.kept.keptAnswers('s1').answers.length, 3, 'the late one is kept all the same');
});

test('the last edits before the app closes or the form is closed are theirs too', async t => {
  const r = await rig(t);
  r.hand({notice: '2 months'});
  await r.keeper.snapAll([HELD]);
  r.hand({company: ''});
  await r.keeper.snap(HELD, {byPerson: r.keeper.editable(HELD)});
  assert.deepEqual(r.theirs(), {notice: '2 months', company: 'cleared'});
});

test('a later fill never takes the place of what is theirs: it is noticed, and over once the page holds it again', async t => {
  const r = await rig(t);
  await r.edit({notice: '2 months', company: ''});
  assert.equal(r.keeper.notTheirs('s1'), '');
  for (const wrong of [{notice: '3 months'}, {notice: ''}, {company: 'Acme'}]) {
    r.shows(wrong); await r.keeper.snap(FILLING);
    assert.equal(r.keeper.notTheirs('s1'), 'unproven', JSON.stringify(wrong));
    assert.deepEqual(r.theirs(), {notice: '2 months', company: 'cleared'}, 'their answers stay theirs');
    r.shows({notice: '2  Months', company: ''}); await r.keeper.snap(FILLING);
    assert.equal(r.keeper.notTheirs('s1'), '', 'the site\'s own spacing or case is the same answer');
  }
});

// Why (coordinator 27, 20 Dec 2026, after three findings of one kind on #5008): nothing is sent by itself unless each answer of theirs was read back from the page since the form was opened; what we do not know holds it.
const LETTER = `Dear team, ${'I build search tools. '.repeat(12)}Regards`, box = (id, value, more = {}) => ({id, type: 'text', label: `Question ${id}`, value, ...more});
const choice = (value, on) => ({name: 'r', type: 'radio', label: 'Remote', value: on, shown: value});
const menu = (shown, picked) => ({id: 'm', type: 'select-one', label: 'Notice', value: shown, shown, picked});
const STATES = [
  // [what the page shows after it opened again, what the person left, what the page was read holding (null: it could not be read), sent by itself?]
  ['the same answer', [box('a', '2 months')], [box('a', '2 months')], true],
  ['only other spacing or case', [box('a', '2 months')], [box('a', '2  Months')], true],
  ['the same long text', [box('a', LETTER)], [box('a', LETTER)], true],
  ['a cleared field, empty', [box('a', ''), box('b', 'x')], [box('a', ''), box('b', 'x')], true],
  ['a cleared field on a step that is not showing, empty', [box('a', ''), box('b', 'x')], [box('a', '', {unseen: true}), box('b', 'x')], true],
  ['the field under a new name', [box('a', '2 months')], [box('z9', '2 months', {label: 'Question a'})], true],
  ['their choice of a group', [choice('Yes', false), choice('No', true)], [choice('Yes', false), choice('No', true)], true],
  ['changed at the start', [box('a', '2 months')], [box('a', '3 months')], false],
  ['changed after 160 characters', [box('a', LETTER)], [box('a', LETTER.replace('Regards', 'Best'))], false],
  ['cut at 160 characters', [box('a', LETTER)], [box('a', LETTER.slice(0, 160))], false],
  ['longer than the most we read', [box('a', 'x'.repeat(20001))], [box('a', 'x'.repeat(20001))], false],
  ['empty', [box('a', '2 months'), box('b', 'x')], [box('a', ''), box('b', 'x')], false],
  ['every field empty at once (a reload)', [box('a', '2 months'), box('b', 'x')], [box('a', ''), box('b', '')], false],
  ['empty on a step that is not showing', [box('a', '2 months')], [box('a', '', {unseen: true})], false],
  ['no choice made in their group', [choice('Yes', false), choice('No', true)], [choice('Yes', false), choice('No', false)], false],
  ['the other choice', [choice('Yes', false), choice('No', true)], [choice('Yes', true), choice('No', false)], false],
  ['their choice of a menu', [menu('3 months', true)], [menu('3 months', true)], true],
  ['a menu back on its default choice', [menu('3 months', true)], [menu('1 month', false)], false],
  ['the field gone', [box('a', '2 months')], [box('b', 'x')], false],
  ['the same value under another question', [box('a', '2 months')], [box('a', '2 months', {label: 'Another question'})], false],
  ['two fields with their question, one different', [box('a', '2 months')], [box('y', '2 months', {label: 'Question a'}), box('z', '', {label: 'Question a'})], false],
  ['the page unreadable', [box('a', '2 months')], null, false],
  ['a cleared field filled again', [box('a', ''), box('b', 'x')], [box('a', 'Acme'), box('b', 'x')], false],
  ['a cleared field holding a dash', [box('a', ''), box('b', 'x')], [box('a', '-'), box('b', 'x')], false],
  ['1.5 read as 15', [box('a', '1.5')], [box('a', '15')], false], ['-5 read as 5', [box('a', '-5')], [box('a', '5')], false],
  ['10% read as 10', [box('a', '10%')], [box('a', '10')], false], ['C++ read as C', [box('a', 'C++')], [box('a', 'C')], false],
];
const BEFORE = new Map([['a', 'filled'], ['b', 'filled']]);
for (const [state, left, shown, sent] of STATES) {
  test(`a form opened again, ${state}: ${sent ? 'proven' : 'held for the person'}, and what is theirs stays kept`, async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'person-proof-'));
    t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
    let fields = left.map(each => (each.type === 'radio' ? {...each, value: !each.value} : {...each, value: BEFORE.get(each.id) || '2', ...(each.shown ? {shown: '2 months'} : {})}));
    const answer = async () => fields && {url: PAGE, snapshot: {fields, files: []}}, kept = createKeptForms(dir, {now: () => 1000});
    const keeper = createFormKeeper({kept, page: async () => 'ws://held', send: async () => {}, read: answer, readEdit: answer, editMs: 1});
    await keeper.snap(FILLING);
    fields = left.map(each => (each.value === '' ? {...each, emptied: true} : each));
    await keeper.snap(HELD, {byPerson: true});
    const owned = () => JSON.stringify(kept.theirsFor(JOB).values.filter(each => each.mine || each.cleared)), mine = owned();
    assert.notEqual(mine, '[]');
    await keeper.launch({session: 's1', url: JOB}, {restoredAt: 1}, 'queued');
    assert.equal(keeper.notTheirs('s1'), 'unproven', 'opened again: nothing is in the new page yet');
    fields = shown;
    await keeper.snap(FILLING);
    assert.equal(keeper.notTheirs('s1'), sent ? '' : 'unproven');
    assert.equal(owned(), mine);
  });
}

// Why (coordinator 27): a page that loads again by itself, a session that ended at the site, or a step gone back to can show a proven answer empty or changed: the later read always wins.
test('a later read of a proven answer that differs takes its proof away, and one that holds it again gives it back', async t => {
  for (const later of [{notice: '', company: '', email: ''}, {notice: ''}, {notice: '3 months'}, {notice: '2 months', company: 'Acme'}]) {
    const r = await rig(t), left = {...FILLED, notice: '2 months', company: ''};
    await r.edit({notice: '2 months', company: ''});
    await r.keeper.launch({session: 's1', url: JOB}, {restoredAt: 1}, 'queued');
    for (const [shown, verdict] of [[left, ''], [{email: 'ada@example.test'}, ''], [{...left, ...later}, 'unproven'], [{email: 'ada@example.test'}, 'unproven'], [left, '']]) {
      r.only(shown); await r.keeper.snap(FILLING);
      assert.equal(r.keeper.notTheirs('s1'), verdict, `${JSON.stringify(later)}, page ${JSON.stringify(shown)}`);
    }
  }
});

test('an answer proven on one step stays proven when the next step no longer shows it', async t => {
  const r = await rig(t);
  await r.edit({notice: '2 months'});
  await r.keeper.launch({session: 's1', url: JOB}, {restoredAt: 1}, 'queued');
  await r.keeper.snap(FILLING);
  r.only({email: 'ada@example.test'}); await r.keeper.snap(FILLING);
  assert.equal(r.keeper.notTheirs('s1'), '');
  r.only(null); await r.keeper.snap(FILLING);
  assert.equal(r.keeper.notTheirs('s1'), 'unproven', 'a page that can no longer be read proves nothing');
});

test('a page that loaded again empty, or that emptied its own fields, clears nothing', async t => {
  const r = await rig(t);
  await r.edit({notice: '2 months'});
  r.shows({notice: '', company: '', email: ''});
  await r.edit({});
  assert.deepEqual(r.theirs(), {notice: '2 months'});
  assert.equal(r.kept.keptAnswers('s1').answers.length, 3, 'every answer is still kept');
  assert.equal(r.keeper.notTheirs('s1'), 'unproven', 'and nothing is sent until the page holds them again');
  await r.edit({email: 'new@example.test'});
  assert.deepEqual(r.theirs(), {notice: '2 months', email: 'new@example.test'}, 'one answer typed after it clears none of the others');
});

// Why (#5026, 21 Dec 2026): a reload was told by counting the empty fields, more than one of them.
test('a person who empties every field at once gets none of the old answers back, only an offer', async t => {
  const r = await rig(t);
  await r.edit({notice: '2 months'});
  await r.edit({notice: '', company: '', email: ''});
  assert.deepEqual(r.theirs(), {notice: 'cleared', company: 'cleared', email: 'cleared'});
  assert.deepEqual([r.kept.keptAnswers('s1').answers, r.kept.theirsFor(JOB).values.filter(each => each.value)], [[], []]);
});

test('a form of one field: emptied by the person it stays empty, loaded again its answer stays', async t => {
  const emptied = await rig(t, {notice: '3 months'}), loaded = await rig(t, {notice: '3 months'});
  await emptied.edit({notice: ''});
  assert.deepEqual(emptied.theirs(), {notice: 'cleared'});
  loaded.shows({notice: ''}); await loaded.edit({});
  assert.deepEqual(loaded.theirs(), {});
  assert.equal(loaded.kept.keptAnswers('s1').answers[0].answer.value, '3 months');
});

test('a long letter they edited comes back whole, and a change at its end is noticed', async t => {
  const r = await rig(t), letter = `${'I have run platforms for years. '.repeat(250)}Kind regards, Ada`;
  await r.edit({company: letter});
  assert.equal(r.theirs().company, letter);
  r.shows({company: letter.replace('Ada', 'Someone')}); await r.keeper.snap(FILLING);
  assert.equal(r.keeper.notTheirs('s1'), 'unproven');
});

test('an answer of theirs is not sent to the AI for a second reading', async t => {
  const r = await rig(t);
  await r.edit({notice: '2'});
  const given = r.kept.answersFor(PAGE, [{field: 'notice', label: LABELS.notice}, {field: 'email', label: LABELS.email}]).answers;
  assert.deepEqual(given.map(each => [each.value, 'recheck' in each && each.recheck !== undefined]), [['2', false], [FILLED.email, true]]);
});

test('a kept copy that cannot be read goes on in its own session, and stays the person\'s to send', async t => {
  const r = await rig(t);
  await r.edit({notice: '2 months'});
  fs.writeFileSync(r.file, '{broken');
  assert.deepEqual([r.keeper.has('s1', JOB), r.keeper.notTheirs('s1')], [true, 'lost']);
  r.shows({notice: '3 months'});
  await r.keeper.snap(FILLING); await r.keeper.snap(FILLING);
  assert.equal(r.keeper.notTheirs('s1'), 'lost', 'a new readable copy does not make the lost edits known');
  assert.deepEqual([r.keeper.has('s9', JOB), r.keeper.notTheirs('s9')], [false, ''], 'nothing kept is nothing lost');
});

for (const [why, spoil] of [['the page holds the kit\'s answer instead', async r => { r.shows({notice: '3 months'}); await r.keeper.snap(FILLING); }], ['a field they cleared is filled', async r => { r.shows({company: 'Acme'}); await r.keeper.snap(FILLING); }],
  ['their copy cannot be read', async r => fs.writeFileSync(r.file, '{broken')], ['', async () => {}]]) {
  test(why ? `Full automation never sends when ${why}` : 'Full automation still sends a page that holds what they left', async t => {
    const r = await rig(t), sections = new Map([['job:📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [];
    const call = async (_, entity, method, args) => {
      if (method === 'get') return entity === 'applications' ? {id: 'job', url: JOB, stage: 'Kit ready'} : null;
      if (method === 'section') return sections.get(`job:${args.name}`) || '';
      if (method === 'set_section') return void sections.set(`job:${args.name}`, args.markdown);
      if (method === 'add') return void events.push(args);
      return [];
    };
    const store = createBackgroundApplyStore({}, {call, now: () => 5000, realNow: () => 5000, uuid: () => 'a1', stopped: () => false});
    const config = {mode: 'auto', chosenAt: '2026-12-20T10:00:00Z', autoConfirmedAt: '2026-12-20T10:00:01Z', auto: {waitMin: 0}};
    const proof = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p'};
    await store.queue(JOB, 's1', 'auto', config); await store.claim(JOB, 's1', 'owned'); await store.ready(JOB, 's1', 'owned', proof);
    await r.edit({notice: '2 months', company: ''});
    await spoil(r);
    const permit = await store.reserve(JOB, 's1', 'owned', {...proof, notTheirs: r.keeper.notTheirs('s1')}, config);
    assert.equal(permit.submit, !why);
    if (why) assert.deepEqual([events.length, (await store.read(JOB)).state], [0, 'needs_user_handoff'], 'no press reserved: it waits for the person');
  });
}

// Where the person's answers meet #4991's marks (live.mjs `ours`, `declares`): the page's word on whose value it is, and a declaration nothing saved states.
test('our own unmarked or late fill is never called theirs, so it cannot hold a send; a new value with no mark of ours is', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'person-marks-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const kept = createKeptForms(dir, {now: () => 1000});
  const marked = (values, byPerson) => kept.save('s1', JOB, {...read({}), snapshot: {files: [], fields: values.map(([id, value, over]) => ({id, type: 'text', label: LABELS[id], value, ...over}))}}, {byPerson});
  const mine = () => kept.keptAnswers('s1').answers.filter(each => each.answer.mine).map(each => each.field);
  marked([['notice', '3 months', {ours: false}], ['company', 'Acme', {ours: true}]], false);
  marked([['notice', '3 months', {ours: false}], ['company', 'Acme AG', {ours: true}]], true);
  assert.deepEqual(mine(), [], 'the same value without a mark, and a value our late fill changed');
  marked([['notice', '3 months', {ours: false}], ['company', 'Beta', {ours: false}], ['email', 'me@example.test', {ours: false}]], true);
  assert.deepEqual(mine().sort(), ['company', 'email'], 'changed by hand, and first seen while the form was theirs');
});

test('a refill types an earlier value only when it was judged; a declaration left for the person is offered, unless they answered it', () => {
  const each = (field, answer) => ({field, label: field, answer: {field, value: 'No', use: 'fill', ...answer}});
  assert.deepEqual(theirsOf({answers: [each('judged', {declares: 'settled'}), each('older', {declares: 'none'}), each('unjudged', {}), each('held', {declares: 'held'}), each('theirs', {declares: 'held', mine: true})]}),
    [{field: 'judged', label: 'judged', value: 'No', mine: false}, {field: 'older', label: 'older', value: 'No', mine: false, once: true}, {field: 'held', label: 'held', cleared: true, held: true}, {field: 'theirs', label: 'theirs', value: 'No', mine: true}]);
});

// Coordinator 27, 21 Dec 2026: the options picked in the drawer hold as their other answers do (#5008), so Full automation never sends a form that lost one.
test('a form that does not hold every option the person picked, or ticks one they left empty, is not proven theirs', async t => {
  const r = await rig(t), box = (value, checked) => ({key: 'tools', value, words: `Tools | ${value}`, checked, given: `${checked ? 1 : 0}.100`}), picked = [box('Excel', true), box('Tableau', false)];
  const save = (boxes, seen = ['tools']) => { const page = read(FILLED); r.kept.save('s1', JOB, {...page, snapshot: {...page.snapshot, boxes, seen}}); };
  save(picked);
  assert.equal(r.kept.notTheirs('s1'), '');
  r.kept.unprove('s1');
  assert.equal(r.kept.notTheirs('s1'), 'unproven', 'opened again: not read yet');
  save([], []);
  assert.equal(r.kept.notTheirs('s1'), 'unproven', 'a step without the question says nothing');
  save([], ['tools']);
  assert.equal(r.kept.notTheirs('s1'), 'unproven', 'the pick is gone from the page');
  save(picked);
  assert.equal(r.kept.notTheirs('s1'), '', 'put back as they left it');
});

// Codex on #5041, 21 Dec 2026: the run reads the page right before Submit, and took what the site had changed for the person's answer.
test('a box the site changes after the person answered never becomes their answer; a newer answer or their own hand does', async t => {
  const r = await rig(t), words = value => `Tools | ${value}`, box = (value, checked, given) => ({key: 'tools', value, words: words(value), checked, ...(given ? {given} : {})});
  const save = (boxes, byPerson = false) => { const page = read(FILLED); r.kept.save('s1', JOB, {...page, snapshot: {...page.snapshot, boxes, seen: ['tools']}}, {byPerson}); };
  const theirs = () => r.kept.boxesFor(JOB).map(each => [each.value, each.checked]), answer = [['Excel', true], ['SQL', false]];
  save([box('Excel', false, '1.100'), box('SQL', false, '0.100')]);
  assert.deepEqual([theirs(), r.kept.notTheirs('s1')], [answer, 'unproven'], 'changed before the first read: the mark says what they answered');
  save([box('Excel', true, '1.100'), box('SQL', false, '0.100')]);
  assert.equal(r.kept.notTheirs('s1'), '');
  for (const [what, boxes] of [['a pick taken off', [box('Excel', false, '1.100'), box('SQL', false, '0.100')]], ['one ticked beside it', [box('Excel', true, '1.100'), box('SQL', true, '0.100')]],
    ['drawn again with another tick', [box('Excel', true), box('SQL', true)]], ['drawn again empty', []]]) {
    save(boxes);
    assert.deepEqual([theirs(), r.kept.notTheirs('s1')], [answer, 'unproven'], what);
  }
  save([], true);
  assert.deepEqual([theirs(), r.kept.notTheirs('s1')], [answer, 'unproven'], 'drawn again empty while the form was theirs');
  save([box('Excel', true), box('SQL', false)]);
  assert.equal(r.kept.notTheirs('s1'), '', 'drawn again as they answered');
  save([box('Excel', false, '0.200'), box('SQL', true, '1.200')]);
  assert.deepEqual([theirs(), r.kept.notTheirs('s1')], [[['Excel', false], ['SQL', true]], ''], 'a second answer in the drawer');
  save([box('Excel', true, '0.200'), box('SQL', true, '1.200')], true);
  save([box('Excel', true, '0.200'), box('SQL', true, '1.200')]);
  assert.deepEqual([theirs(), r.kept.notTheirs('s1')], [[['Excel', true], ['SQL', true]], ''], 'ticked by their own hand on the page, and still theirs at the next read');
});

// Codex on #5041, 21 Dec 2026: a box kept its id and value and stood for another option, and the tick alone was taken as proof.
test('a box that now names another option, or one the site adds and ticks in the same question, proves nothing of what they picked', async t => {
  const r = await rig(t), box = (id, word, checked, given) => ({key: id, value: 'on', name: 'tools', words: `Tools | ${word}`, checked, ...(given ? {given} : {})}), excel = box('t1', 'Excel', true, '1.100'), sql = box('t2', 'SQL', false, '0.100');
  const save = (boxes, byPerson = false) => { const page = read(FILLED); r.kept.save('s1', JOB, {...page, snapshot: {...page.snapshot, boxes, seen: ['t1', 't2', 't3']}}, {byPerson}); };
  const words = () => r.kept.boxesFor(JOB).filter(each => each.given).map(each => each.words), asked = ['Tools | Excel', 'Tools | SQL'];
  for (const [what, boxes, byPerson] of [['renamed', [box('t1', 'Tableau', true), sql]], ['renamed with our mark on it', [box('t1', 'Tableau', true, '1.100'), sql]], ['renamed while the form was theirs', [box('t1', 'Tableau', true, '1.100'), sql], true],
    ['one more option, ticked', [excel, sql, box('t3', 'Looker', true)]]]) {
    save([excel, sql]);
    assert.equal(r.kept.notTheirs('s1'), '', `${what}: as they answered first`);
    save(boxes, byPerson);
    assert.deepEqual([words(), r.kept.notTheirs('s1')], [asked, 'unproven'], what);
  }
  save([excel, sql], true);
  assert.equal(r.kept.notTheirs('s1'), '', 'as they answered again');
});

// Coordinator 27, 21 Dec 2026; the page's side with the real reader: app-core/test/kept-boxes.test.js.
test('the kept form of a cleared box whose words changed is not proven theirs, and one with the same words is', async t => {
  const r = await rig(t), box = (words, checked) => ({key: 'news', value: 'on', words, checked});
  const save = (one, theirs, byPerson = false) => { const page = read(FILLED); r.kept.save('s1', JOB, {...page, snapshot: {...page.snapshot, boxes: theirs ? [one] : [], seen: ['news'], every: [one]}}, {byPerson}); };
  save(box('News', false), true, true);
  assert.equal(r.kept.notTheirs('s1'), '');
  for (const [words, checked, verdict] of [['Offers', true, 'unproven'], ['Offers', false, 'unproven'], ['News', true, 'unproven'], ['News', false, '']]) {
    r.kept.unprove('s1');
    assert.equal(r.kept.notTheirs('s1'), 'unproven', 'opened again');
    save(box(words, checked), checked);
    assert.deepEqual([r.kept.boxesFor(JOB).map(each => [each.words, each.checked]), r.kept.notTheirs('s1')], [[['News', false]], verdict], `${words}, ${checked}`);
  }
});

// Why (22 Dec 2026, A168, run 50981394878): an answer given in the drawer was kept under the question's words ("Salary") while the page reads that box "Salary *", so it was never proven and Full
// automation held every such form back although the page held the answer.
const textBox = (field, label, value) => ({id: field, type: 'text', label, value, ...(value ? {ours: true} : {})});
function drawer(t, boxes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'person-wins-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const kept = createKeptForms(dir, {now: () => 1000});
  const reads = values => kept.save('s1', JOB, {url: PAGE, snapshot: {fields: boxes.map(([field, label]) => textBox(field, label, values[field] || '')), files: []}});
  const asked = (field, label) => kept.noteAsked(PAGE, {asked: [{field, label, answer: {value: ''}}], facts: []}, JOB);
  return {kept, reads, asked, why: () => kept.notTheirs('s1')};
}

test('a drawer answer is proven by the box it went into, although the page stars its label', t => {
  for (const before of [true, false]) {
    const r = drawer(t, [['salary', 'Salary *']]);
    r.reads({});
    r.asked('salary', 'Salary');
    if (before) r.reads({salary: '85000'});   // the check read the page before the answer was kept, or only after it
    assert.equal(r.kept.answerMine('s1', 'Salary', '85000'), true);
    r.reads({salary: '85000'});
    assert.equal(r.why(), '', `read before the keep: ${before}`);
    r.reads({salary: '90000'});   // and a page that holds something else is still not sent
    assert.equal(r.why(), 'unproven');
  }
});

test('an answer already kept under the starless words recovers at the next read, and only when the page holds it', t => {
  const r = drawer(t, [['salary', 'Salary *']]);
  r.asked('salary', 'Salary');
  assert.equal(r.kept.answerMine('s1', 'Salary', '85000'), false, 'no kept form yet');
  r.reads({});
  r.kept.answerMine('s1', 'Salary', '85000');
  assert.equal(r.why(), 'unproven', 'nothing has read the page since');
  r.reads({salary: '12'});
  assert.equal(r.why(), 'unproven', 'the page holds another value');
  r.reads({salary: '85000'});
  assert.equal(r.why(), '');
});

test('of two boxes with nearly the same words the answer proves only the one it went into, never its twin', t => {
  const r = drawer(t, [['now', 'Salary'], ['wanted', 'Salary *']]);
  r.reads({});
  r.asked('wanted', 'Salary');
  r.kept.answerMine('s1', 'Salary', '85000');
  r.reads({now: '85000'});   // the twin holds the value, the box it was written into does not
  assert.equal(r.why(), 'unproven');
  r.reads({now: '85000', wanted: '85000'});
  assert.equal(r.why(), '');
});

test('a send held for an unproven answer can name its field, never its words or value', t => {
  const r = drawer(t, [['salary', 'Salary *']]);
  r.reads({});
  r.asked('salary', 'Salary');
  r.kept.answerMine('s1', 'Salary', '85000');
  assert.deepEqual(r.kept.unproven('s1'), ['salary']);
  r.reads({salary: '85000'});
  assert.deepEqual(r.kept.unproven('s1'), []);
});
