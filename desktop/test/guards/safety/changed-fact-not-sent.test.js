// Guard: safety — after a fact changes in Your details, a form filled before it is asked again and never sent with the old answer; what the person typed for that job stays.
// Why (A309, 24 Dec 2026, seen live): the Profile said 0 months of notice while three waiting forms still held "1 month", and a kept answer came back for 30 days whatever changed.
// The real answer route, kept forms, answer record and store gate; only the AI, the page and the browser are stood in. Everyone here is made up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createAnswerChains} from '../../../lib/answer-chain.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {nextCheck} from '../../../lib/answer-check.js';
import {dueAtOf} from '../../../lib/background-apply-batch.js';
import {changedFactsFor, createChangedFacts, currentKit, detailStands, plainlyOther, quoteGone, stillSaid, withCurrentKits} from '../../../lib/changed-facts.js';
import {createKeptForms, keptFormsFor} from '../../../lib/kept-forms.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import {refillChanged} from '../../../lib/refill-changed.js';
import * as sections from '../../../lib/profile-sections.js';
import {localEnv} from '../../../lib/server-env.js';
import {createStorage} from '../../../lib/storage.js';
import {sessionTabUrl} from '../../../lib/session-tab.js';
import {handleExtension} from '../../../shared/app-core/extension.js';

const JOB = 'https://jobs.example.test/role-7';
const NOTICE = 'How long is your notice period?', TOOL = 'Which tool do you use most?', WHY = 'What would you like to do next?';
const FORM = [{field: 'notice', label: NOTICE, type: 'text'}, {field: 'tool', label: TOOL, type: 'text'}, {field: 'next', label: WHY, type: 'text'}];
const OLD = 'Notice period: 1 month, ends at month-end', NEW = 'Notice period: 0 months';
const UNCLEAR = 'Notice period: free to start now, 0 months';   // other words and another number: only the AI can say
const answer = (field, value, source = '', over = {}) => ({field, value, use: 'fill', confidence: 'high', note: '', category: 'normal', fact: source ? 'other_saved' : 'none', link_box: 'none', declares: 'none', source, ...over});
const FIRST = [answer('notice', '1 month', OLD, {fact: 'notice_period'}), answer('tool', 'Lathe', 'Main tool: Lathe'), answer('next', 'Lead a small workshop', '', {fact: 'employment_history'})];

// The AI that compares an old line with today's: `same`: the old lines it finds said in other words. It counts its calls; `down`: it does not answer.
function comparer({same = [], down = false} = {}) {
  const state = {calls: 0, down, client: {messages: {create: async request => {
    state.calls += 1;
    if (state.down) throw new Error('the AI is busy');
    const old = [...request.messages[0].content.split('</old_lines>')[0].matchAll(/^(o\d+): (.*)$/gm)];
    return {content: [{type: 'text', text: JSON.stringify({changed: old.filter(([, , line]) => !same.includes(line)).map(([, id]) => id)})}]};
  }}}};
  return state;
}

function rig(t, {touched = [], busy = false, judge = comparer(), JOB: OWN = JOB, id = 's7', shared = null, recheckMs = 3600000, clock = {at: 0}, askMs = 1000} = {}) {
  const JOB = OWN, TAB = sessionTabUrl(JOB, id);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'changed-fact-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const saved = shared?.saved || {profile: `Name: Ada Tester\nMain tool: Lathe\n${OLD}`, standard: ''}, logs = [], ai = {busy, calls: 0};
  let page = {};
  const kept = shared?.kept || createKeptForms(path.join(dir, 'kept')), chains = shared?.chains || createAnswerChains(path.join(dir, 'chains'));
  const changed = shared?.changed || createChangedFacts({kept, chains, texts: async () => saved, ai: async () => ({client: judge.client, model: 'm'}), log: (...line) => logs.push(JSON.stringify(line)), now: () => clock.at, askMs});
  const read = async () => ({url: TAB, storage: {cookies: [], origins: []}, snapshot: {files: [], fields: FORM.map(({field, label}) => ({id: field, name: field, type: 'text', label, value: page[field] || '', declares: 'settled'}))}});
  let told = 0;
  const keeper = createFormKeeper({kept, changed, factChanged: () => { told += 1; }, page: async () => 'ws://held', send: async () => {}, read, readEdit: read, editMs: 1, recheckMs});
  /** One fill: what was kept is dropped where its fact changed, the route is asked for the form's questions, the page takes what may be typed and is read. -> {asked: the questions the AI got, typed, proposed}. */
  async function fill(says) {
    const asked = [];
    const aiClient = {messages: {create: async (request, options) => {
      ai.calls += 1;
      if (ai.busy) throw new Error('the AI is busy');
      const reply = said => ({stop_reason: 'end_turn', usage: {input_tokens: 1, output_tokens: 1, billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify(said)}]});
      if (options.headers['x-jp-action'] === 'open_questions') {
        return reply({touched: [...request.messages[0].content.matchAll(/^(q\d+): (.*)$/gm)].filter(([, , label]) => touched.some(each => label.startsWith(each))).map(([, id]) => id)});
      }
      const fields = JSON.parse(request.messages[0].content.match(/<form_fields>\n(.*)\n<\/form_fields>/s)[1]).map(each => each.field);
      asked.push(...fields);
      return reply({eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], answers: says.filter(each => fields.includes(each.field))});
    }}};
    const env = {EXTENSION_TOKEN: 'fictional', aiClient, PROFILE_TEXT: saved.profile, ANSWERS_TEXT: saved.standard, KNOWLEDGE_TEXT: '', store: {findJob: async () => null},
      nightAnswers: async (url, fields) => { await changed.drop(JOB); return kept.answersFor(url, fields, JOB); }, onKeptChecked: (url, checked) => { kept.markChecked(url, checked, JOB); }, onAsked: (url, said) => { kept.noteAsked(url, said, JOB); }, onKeptDoubted: (url, keys) => { kept.markDoubted(url, keys, JOB); }};
    const response = await handleExtension(new Request('http://127.0.0.1/extension/answer', {method: 'POST', headers: {Authorization: 'Bearer fictional', 'content-type': 'application/json'}, body: JSON.stringify({url: TAB, fields: FORM})}), env);
    const {answers} = await response.json(), of = use => Object.fromEntries(answers.filter(each => each.use === use && each.value).map(each => [each.field, each.value]));
    assert.equal(answers.some(each => 'facts' in each || 'asked' in each || 'doubt' in each), false, 'our marks never reach the page');
    page = of('fill');
    await keeper.snap({id, url: JOB, background: {state: 'filling'}});
    return {asked, typed: page, proposed: of('propose')};
  }
  return {saved, kept, chains, changed, keeper, fill, logs, ai, judge, told: () => told, hand: values => { page = {...page, ...values}; }};
}
const ANEW = [answer('notice', '0 months', NEW, {fact: 'notice_period'}), answer('tool', 'Lathe', 'Main tool: Lathe'), answer('next', 'Lead a small workshop', '', {fact: 'employment_history'})];

test('scenario: the notice changes after the form was filled: reopened, it asks that question again and holds the new answer', async t => {
  const r = rig(t), first = await r.fill(FIRST);
  assert.deepEqual([first.asked, first.typed.notice], [['notice', 'tool', 'next'], '1 month']);
  assert.deepEqual((await r.fill(ANEW)).typed, first.typed, 'positive control: nothing changed, the kept answers come back');
  r.saved.profile = r.saved.profile.replace(OLD, NEW);
  assert.equal(await r.changed.held('s7'), 1);
  const again = await r.fill(ANEW);
  assert.deepEqual([again.asked, again.typed], [['notice'], {notice: '0 months', tool: 'Lathe', next: 'Lead a small workshop'}]);
  assert.equal(await r.changed.held('s7'), 0, 'once: the new answer rests on the new line');
  assert.deepEqual((await r.fill(ANEW)).asked, []);
  assert.equal(r.logs.join().includes('month'), false, 'no word of an answer in the log');
});

test('the old value never comes back while the AI has no answer: the question is open', async t => {
  const r = rig(t);
  await r.fill(FIRST);
  r.saved.profile = r.saved.profile.replace(OLD, NEW);
  const again = await r.fill([]);
  assert.deepEqual([again.typed.notice, again.proposed.notice], [undefined, undefined]);
  assert.equal(r.kept.theirsFor(JOB).values.some(each => each.value === '1 month'), false, 'nor by the page\'s own put-back');
});

test('a fact that changes while the form is being filled: the old text still on the page is not taken for a new answer, and a site that keeps putting it back is given to the person', async t => {
  const r = rig(t, {JOB: 'https://jobs.example.test/role-draft', id: 'draft'}), job = 'https://jobs.example.test/role-draft';
  await r.fill(FIRST);
  r.saved.profile = r.saved.profile.replace(OLD, NEW);
  assert.equal(await r.changed.drop(job), 1);
  const item = {id: 'draft', url: job, background: {state: 'ready_for_review'}};
  let rounds = 0;
  const parts = {store: {restore: async () => { rounds += 1; return {state: 'queued', mode: 'fill'}; }}, keeper: r.keeper, serial: work => work(), browser: () => ({closeSession: async () => true}), reopen: async () => {}};
  for (let look = 0; look < 4; look += 1) {
    await r.keeper.snap(item);   // the page holds the old text again
    assert.equal(await r.keeper.oldFact('draft'), 'fact_changed');
    await refillChanged({items: [item], parts, changed: r.changed, log: () => {}});
  }
  assert.equal(rounds, 2);
  assert.equal((await r.fill(ANEW)).typed.notice, '0 months');
  assert.equal(await r.keeper.oldFact('draft'), '');
});

test('what the person typed for this one job stays theirs', async t => {
  const r = rig(t);
  await r.fill(FIRST);
  r.hand({notice: '2 months'});
  await r.keeper.snap({id: 's7', url: JOB, background: {state: 'ready_for_review'}}, {byPerson: true});
  r.saved.profile = r.saved.profile.replace(OLD, NEW);
  assert.equal(await r.changed.drop(JOB), 0);
  assert.equal(r.kept.theirsFor(JOB).values.find(each => each.field === 'notice').value, '2 months');
});

test('an answer that names no source is judged against a new line: one it bears on is asked again and another value only proposed', async t => {
  const r = rig(t, {touched: [WHY]});
  await r.fill(FIRST);
  r.saved.profile += '\nNext step: a job without a team to lead';
  const again = await r.fill([answer('next', 'Work on my own projects', 'Next step: a job without a team to lead')]);
  assert.deepEqual([again.asked, again.typed.next, again.proposed.next], [['next'], undefined, 'Work on my own projects']);
});

// Why (A328, 24 Dec 2026, seen live on 0.9.111): the first start after the change offered the new answer; the next one typed "Within one month" again, and the form counted as complete.
const LOOSE = answer('notice', '1 month', '', {fact: 'notice_period'}), OTHER = [answer('notice', '0 months', '', {fact: 'notice_period'})];
for (const checked of [false, true]) {
  test(`two restarts after the fact changed: the old answer never comes back, ${checked ? 'also one an earlier restart had checked' : 'first time read again'}`, async t => {
    const r = rig(t, {touched: [NOTICE]});
    await r.fill([LOOSE, ...FIRST.slice(1)]);
    if (checked) r.kept.markChecked(sessionTabUrl(JOB, 's7'), r.kept.formOf('s7').answers.map(each => ({key: `${each.field}\n${each.label}`, answer: each.answer})), JOB);
    r.saved.profile = r.saved.profile.replace(OLD, NEW);
    for (let restart = 1; restart <= 3; restart += 1) {
      const again = await r.fill(OTHER);
      assert.deepEqual([again.typed.notice, again.proposed.notice, again.typed.tool], [undefined, '0 months', 'Lathe'], `restart ${restart}`);
    }
    assert.equal(r.kept.theirsFor(JOB).values.some(each => each.value === '1 month'), false);
    assert.equal(r.logs.join().includes('month'), false);
  });
}

test('an answer in doubt stays in doubt until the AI has said: a busy or silent AI at one restart does not make the next one type it', async t => {
  const r = rig(t, {touched: [NOTICE]});
  await r.fill([LOOSE, ...FIRST.slice(1)]);
  r.saved.profile = r.saved.profile.replace(OLD, NEW);
  assert.equal((await r.fill([])).typed.notice, undefined, 'the AI left it out');
  r.ai.busy = true;
  assert.equal((await r.fill([])).typed.notice, undefined);
  r.ai.busy = false;
  assert.deepEqual([(await r.fill(OTHER)).proposed.notice, (await r.fill([])).typed.notice], ['0 months', undefined]);
});

test('a form an older build left with the old answer back in it: the AI had proposed another, so it is asked again', async t => {
  const r = rig(t), tab = sessionTabUrl(JOB, 's7');
  await r.fill([LOOSE, ...FIRST.slice(1)]);
  r.kept.noteAsked(tab, {asked: [{field: 'notice', label: NOTICE, answer: {...OTHER[0], use: 'propose'}}], facts: []}, JOB);
  const again = await r.fill(OTHER);
  assert.deepEqual([again.asked.includes('notice'), again.typed.notice, again.proposed.notice], [true, undefined, '0 months']);
});

test('an answer asked again because its fact changed is no lost answer; one that is lost still counts', async t => {
  const r = rig(t, {touched: [NOTICE]}), run = fields => ({pageUrl: sessionTabUrl(JOB, 's7'), trace: fields.map(field => ({label: FORM.find(each => each.field === field).label, reason: 'proposed for you to confirm'}))});
  await r.fill([LOOSE, ...FIRST.slice(1)]);
  r.saved.profile = r.saved.profile.replace(OLD, NEW);
  await r.fill(OTHER);
  assert.deepEqual([r.kept.offeredAgain(run(['notice']), JOB), r.kept.offeredAgain(run(['notice', 'tool']), JOB)], [0, 1]);
});

test('a new line nobody could judge: an answer about a saved fact that names no line is shown, not typed; the others are typed', async t => {
  const r = rig(t);
  await r.fill([answer('notice', '1 month', '', {fact: 'notice_period'}), ...FIRST.slice(1)]);
  r.saved.profile = r.saved.profile.replace(OLD, NEW);
  r.ai.busy = true;
  const again = await r.fill([]);
  assert.deepEqual([again.typed, again.proposed], [{tool: 'Lathe', next: 'Lead a small workshop'}, {notice: '1 month'}]);
});

test('saved texts that are empty or cannot be read change nothing', async t => {
  const r = rig(t);
  await r.fill(FIRST);
  r.saved.profile = '';
  assert.equal(await r.changed.held('s7'), 0);
  const broken = createChangedFacts({kept: r.kept, chains: r.chains, texts: async () => { throw new Error('no store'); }, log: () => {}});
  assert.deepEqual([await broken.held('s7'), await broken.drop(JOB)], [0, 0]);
});

test('a drafted kit leaves out the answer whose recorded line is gone, and the one a kept form just lost', async () => {
  const kit = {answers: [{field: 'notice', question: NOTICE, answer: '1 month'}, {field: 'years', question: 'Years with a lathe', answer: '6'}, {field: 'tool', question: TOOL, answer: 'Lathe'}], cover_letter: 'Hello'};
  const chain = {kit: {answers: [{field: 'notice', question: NOTICE, answer: '1 month', fact: 'notice_period', quote: OLD}, {field: 'years', question: 'Years with a lathe', answer: '6', fact: 'years_experience', quote: 'Six years at the lathe, from the CV'}]}};
  const of = got => got.answers.map(each => each.field);
  assert.equal(currentKit(kit, chain, quote => quoteGone(quote, ['Main tool: Lathe', OLD])), kit, 'nothing changed: the same kit');
  const gone = lines => quote => quoteGone(quote, lines);
  assert.deepEqual(of(currentKit(kit, chain, gone([NEW]))), ['years', 'tool'], 'a line of the CV is not among the saved ones, so its absence says nothing');
  assert.deepEqual(of(currentKit(kit, null, () => false, [{label: NOTICE, value: '1 month'}])), ['years', 'tool'], 'an older kit with no record');
  assert.deepEqual([quoteGone('1 month', [NEW]), quoteGone('', [NEW]), quoteGone(OLD, [NEW])], [false, false, true]);
  const store = withCurrentKits({findJob: async url => ({id: 'a', url}), kit: async () => kit}, {kit: async (url, given) => ({...given, url})});
  await store.findJob(JOB);
  assert.equal((await store.kit('a')).url, JOB);
});

// The application store as the gate asks it, for the one job: its sections and events in memory.
const storeCall = (sections, events) => async (_, entity, method, args) => {
  if (method === 'get') return entity === 'applications' ? {id: 'job', url: JOB, stage: 'Kit ready'} : null;
  if (method === 'section') return sections.get(`job:${args.name}`) || '';
  if (method === 'set_section') return void sections.set(`job:${args.name}`, args.markdown);
  if (method === 'add') return void events.push(args);
  return [];
};

test('Full automation: with the old answer in the form the gate sends nothing, and the form is filled again in its own mode', async t => {
  const r = rig(t), sections = new Map([['job:📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], opened = [];
  const call = storeCall(sections, events);
  const store = createBackgroundApplyStore({}, {call, now: () => 5000, realNow: () => 5000, uuid: () => 'a1', stopped: () => false});
  const config = {mode: 'auto', chosenAt: '2026-12-24T10:00:00Z', autoConfirmedAt: '2026-12-24T10:00:01Z', auto: {waitMin: 0}};
  const proof = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p'};
  const toReady = async () => { await store.claim(JOB, 's7', 'owned'); await store.ready(JOB, 's7', 'owned', proof); };
  const reserve = async () => store.reserve(JOB, 's7', 'owned', {...proof, notTheirs: r.keeper.notTheirs('s7') || await r.keeper.oldFact('s7')}, config);
  await store.queue(JOB, 's7', 'auto', config);
  await r.fill(FIRST);
  await toReady();
  r.saved.profile = r.saved.profile.replace(OLD, NEW);
  const item = {id: 's7', url: JOB, background: await store.read(JOB)};
  const parts = {store, keeper: r.keeper, serial: work => work(), browser: () => ({closeSession: async id => { opened.push(`closed ${id}`); return true; }}), reopen: async (_, state) => { opened.push(state.state); }};
  assert.deepEqual(await refillChanged({items: [item], parts, changed: r.changed, log: () => {}}), ['s7']);
  const queued = await store.read(JOB);
  assert.deepEqual([opened, queued.state, queued.mode, queued.autoConfirmedAt], [['closed s7', 'queued'], 'queued', 'auto', config.autoConfirmedAt]);
  await toReady();   // the page still holds the old answer: nobody filled it again
  const refused = await reserve();
  assert.deepEqual([refused.submit, refused.reason, events.length, r.told() > 0], [false, 'incomplete_or_uncertain', 0, true]);
});

test('a form filled again with the new answer may be sent; one that is pressed, stopped or filling is left alone', async t => {
  const r = rig(t);
  await r.fill(FIRST);
  r.saved.profile = r.saved.profile.replace(OLD, NEW);
  const parts = {store: {restore: async () => assert.fail('never asked')}, keeper: r.keeper, serial: work => work(), browser: () => assert.fail('never reached'), reopen: async () => {}};
  const each = (state, over = {}) => ({id: 's7', url: JOB, background: {state, ...over.background}, ...over.item});
  const items = [each('filling'), each('submitting'), each('ready_for_review', {item: {stuck: 'stopped'}}), each('ready_for_review', {item: {outcome: 'applied'}}), each('needs_user_handoff', {background: {manualOverride: true, reason: 'captcha_preflight'}})];
  assert.deepEqual(await refillChanged({items, parts, changed: r.changed, log: () => {}}), []);
  await r.fill(ANEW);
  assert.equal(await r.keeper.oldFact('s7'), '');
});

test('a line only tidied, moved or joined is no changed fact, and no AI is asked', async t => {
  const pay = 'Salary expectation: 120000 CHF';
  assert.deepEqual([
    stillSaid(pay, ['Salary expectation, Switzerland: 120,000 CHF']), stillSaid(pay, ["Yearly pay: 120'000 CHF"]), stillSaid('Notice: 1 month', ['Notice period: 1 month, ends at month-end']),
    stillSaid(pay, ['Salary expectation: 130,000 CHF']), stillSaid(pay, ['Salary expectation: 120,000 EUR']), stillSaid('Ready to relocate: Yes', ['Ready to relocate: No', 'Driving licence: Yes']), stillSaid('Notice: 1 month', ['Trial contract: 1 month'])],
  [true, true, true, false, false, false, false]);
  const r = rig(t);
  await r.fill(FIRST);
  r.saved.standard = 'Leaving my job: 1 month, ends at month-end; from the 1st';
  r.saved.profile = r.saved.profile.replace(`\n${OLD}`, '');
  assert.deepEqual([await r.changed.held('s7'), (await r.fill(ANEW)).typed.notice, r.judge.calls], [0, '1 month', 0]);
});

test('a fact with two answers the person has not picked from yet changes nothing', async t => {
  const r = rig(t);
  await r.fill(FIRST);
  r.saved.profile = r.saved.profile.replace(OLD, `${OLD} (two answers: 0 months)`);
  assert.deepEqual([await r.changed.held('s7'), r.judge.calls], [0, 0]);
});

test('the saved pages are read as they stand, from the store the app uses', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-pages-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const storage = createStorage(dir, {encrypt: value => value, decrypt: value => value});
  storage.saveSettings({store: 'sqlite', telemetry: false});
  await sections.save(storage, Object.keys(sections.SECTIONS)[0], [{label: 'Notice period', value: '0 months'}]);
  const {profile, standard} = await localEnv(storage).savedPages();
  assert.match(profile, /Notice period: 0 months/);
  assert.equal(typeof standard, 'string');
  // The app's own check, wired: a form filled on the old line is found through the real store.
  const kept = keptFormsFor(storage), forms = {files: [], fields: [{id: 'notice', name: 'notice', type: 'text', label: NOTICE, value: '1 month', declares: 'settled'}]};
  kept.save('w1', JOB, {url: sessionTabUrl(JOB, 'w1'), storage: {cookies: [], origins: []}, snapshot: forms});
  kept.noteAsked(sessionTabUrl(JOB, 'w1'), {asked: [{field: 'notice', label: NOTICE, answer: {...FIRST[0], cited: true}}], facts: []}, JOB);
  kept.dropAnswers('w1', kept.formOf('w1').answers);
  kept.save('w1', JOB, {url: sessionTabUrl(JOB, 'w1'), storage: {cookies: [], origins: []}, snapshot: forms});
  assert.equal(await changedFactsFor(storage).held('w1', {sure: true}), 1);
});

test('a line reworded is judged once, and the same meaning keeps the answer', async t => {
  const r = rig(t, {judge: comparer({same: [OLD]})});
  await r.fill(FIRST);
  r.saved.profile = r.saved.profile.replace(OLD, 'Notice period: one month, to the end of a month');
  for (let again = 0; again < 3; again += 1) assert.equal((await r.fill(ANEW)).typed.notice, '1 month');
  assert.equal(r.judge.calls, 1, 'remembered until the saved lines change');
});

test('nobody could judge or answer: the box is left open, the rest of the form comes back, and no reopening starts another', async t => {
  const r = rig(t, {judge: comparer({down: true})});
  await r.fill(FIRST);
  r.saved.profile = r.saved.profile.replace(OLD, UNCLEAR);
  const item = {id: 's7', url: JOB, background: {state: 'ready_for_review'}}, parts = {store: {restore: async () => assert.fail('a form is never sent round on a guess')}, keeper: r.keeper, serial: work => work(), browser: () => null, reopen: async () => {}};
  assert.deepEqual(await refillChanged({items: [item], parts, changed: r.changed, log: () => {}}), []);
  assert.equal(await r.keeper.oldFact('s7'), 'fact_unsure', 'but it is not sent either');
  assert.equal(r.told(), 0);
  r.ai.busy = true;
  for (let reopening = 0; reopening < 3; reopening += 1) {
    const before = r.ai.calls, again = await r.fill(ANEW);
    assert.deepEqual([again.typed.notice, again.proposed.notice, again.typed.tool], [undefined, undefined, 'Lathe']);
    assert.ok(r.ai.calls - before <= 3, 'one try a reopening');   // the route's own retry of a failed ask included
    assert.deepEqual(await refillChanged({items: [item], parts, changed: r.changed, log: () => {}}), []);
  }
  r.ai.busy = false;
  assert.equal((await r.fill(ANEW)).typed.notice, '0 months', 'asked again as soon as the AI answers');
});

test('ten waiting forms after one changed fact: one comparison for all, then one question each', async t => {
  const first = rig(t), forms = [first];
  for (let n = 1; n < 10; n += 1) forms.push(rig(t, {JOB: `https://jobs.example.test/role-7${n}`, id: `s7${n}`, shared: first, judge: first.judge}));
  const answers = list => list.filter(each => each.field !== 'next');   // every answer names its line
  for (const form of forms) await form.fill(answers(FIRST));
  const counted = async work => { const from = forms.map(form => form.ai.calls), got = await Promise.all(forms.map(work)); return {got, calls: forms.reduce((sum, form, i) => sum + form.ai.calls - from[i], 0)}; };
  const unchanged = (await counted(form => form.fill(answers(FIRST)))).calls;
  first.saved.profile = first.saved.profile.replace(OLD, UNCLEAR);
  const {got: again, calls} = await counted(form => form.fill(answers(ANEW)));
  t.diagnostic(`AI calls for ten reopened forms: ${unchanged} with nothing changed, ${calls} + ${first.judge.calls} comparison after one changed fact`);
  assert.ok(calls - unchanged <= 20, 'at most two more a form');
  assert.equal(first.judge.calls, 1);
  assert.deepEqual(again.map(each => [each.asked, each.typed.notice]), forms.map(() => [['notice'], '0 months']));
});

test('a contact detail the app typed: an old one is found with no AI and dropped, today\'s and the person\'s own stay', async t => {
  const r = rig(t), PHONE = 'Phone number', field = (value, over) => ({id: 'phone', name: 'phone', type: 'tel', label: PHONE, value, declares: 'settled', ...over});
  const save = (value, by = {}) => r.kept.save('s7', JOB, {url: sessionTabUrl(JOB, 's7'), storage: {cookies: [], origins: []}, snapshot: {files: [], fields: [field(value, by.over)]}}, {byPerson: !!by.byPerson});
  const won = value => r.chains.note(JOB, [{question: PHONE, field: 'phone', type: 'tel', looked: [], won: {place: 'your details', value}, outcome: 'filled', wrote: value, kept: '079 111 11 11'}]);
  r.saved.contact = {phone: '+41 79 111 11 11', email: 'ada@example.test'};
  save('079 111 11 11'); won('+41791111111');
  assert.equal(await r.changed.held('s7'), 0);
  assert.equal(r.changed.named(JOB, r.kept.theirsFor(JOB)).values[0].by, 'details');
  r.saved.contact = {phone: '+41 79 222 22 22', email: 'ada@example.test'};
  assert.deepEqual([await r.changed.held('s7', {sure: true}), r.judge.calls], [1, 0]);
  r.saved.contact = {};
  assert.equal(await r.changed.held('s7'), 0, 'details that could not be read are no change');
  r.saved.contact = {phone: '+41 79 222 22 22'};
  assert.equal(await r.changed.drop(JOB), 1);
  r.saved.contact = {phone: '+41 79 111 11 11'};
  save('079 111 11 11');
  assert.equal(await r.changed.held('s7'), 0, 'the old number saved again is today\'s');
  save('079 333 33 33', {byPerson: true});
  assert.equal(await r.changed.held('s7'), 0, 'theirs');
  assert.equal(r.changed.named(JOB, r.kept.theirsFor(JOB)).values[0].by, undefined);
});

test('one detail in another spelling, or a part of it, is the same detail', () => {
  const contact = {full_name: 'Ada Maria Tester', phone: '+41 79 000 00 00', email: 'ada@example.test'};
  assert.deepEqual(['Ada', 'Tester', '+41790000000', '079 000 00 00', '+41', 'ada@example.test'].map(each => detailStands(each, contact)), [true, true, true, true, true, true]);
  assert.deepEqual(['Adele', '+41791111111', 'old@example.test'].map(each => detailStands(each, contact)), [false, false, false]);
});

test('plainly another number of the same unit is a changed fact with no AI; anything less plain is not decided here', () => {
  const other = (old, ...now) => plainlyOther(`Notice period: ${old}`, now.map(each => `Notice period: ${each}`));
  assert.deepEqual([other('1 month, ends at month-end', '0 months'), other('120000 CHF', '130,000 CHF'), other('80%', '100%')], [true, true, true]);
  assert.deepEqual([other('1 month', '4 weeks'), other('1 month', 'one month'), other('1 month', '1 month, or less'), other('3 years Python, 5 years Java', '5 years Java, 3 years Python'), other('120000 CHF gross', '100000 CHF net'),
    other('1 month', '0 months', '2 months'), plainlyOther('Notice period: 1 month', ['Trial period: 3 months'])], [false, false, false, false, false, false, false]);
});

test('the AI does not answer: the wait has an end, the next ask rests a little, and the form is looked at again by itself', async t => {
  const clock = {at: 1000}, r = rig(t, {clock, askMs: 5, recheckMs: 5});
  await r.fill(FIRST);
  r.saved.profile = r.saved.profile.replace(OLD, UNCLEAR);
  const answers = r.judge.client.messages.create;
  let hung = 0;
  r.judge.client.messages.create = () => { hung += 1; return new Promise(() => {}); };
  assert.equal(await r.keeper.oldFact('s7'), 'fact_unsure');
  assert.deepEqual([hung, r.told()], [1, 0], 'one ask, and no refill on a guess');
  assert.equal(r.keeper.unchecked('s7'), NOTICE);
  r.judge.client.messages.create = answers;
  clock.at += 20_000;
  for (let turn = 0; turn < 400 && !r.told(); turn += 1) await new Promise(resolve => { setTimeout(resolve, 5); });
  assert.deepEqual([r.told() > 0, r.judge.calls], [true, 1], 'changed: filled again with nobody asking');
});

test('Full automation: an answer still being checked keeps the form Ready and unsent, is looked at again, and after 10 minutes waits for the person\'s own Send', async () => {
  const sections = new Map([['job:📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], clock = {at: 1_000_000};
  const call = storeCall(sections, events);
  const store = createBackgroundApplyStore({}, {call, now: () => clock.at, realNow: () => clock.at, uuid: () => 'a1', stopped: () => false});
  const config = {mode: 'auto', chosenAt: '2026-12-24T10:00:00Z', autoConfirmedAt: '2026-12-24T10:00:01Z', auto: {waitMin: 0}};
  const proof = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p'};
  const reserve = notTheirs => store.reserve(JOB, 's7', 'owned', {...proof, notTheirs, uncheckedAnswer: NOTICE}, config);
  await store.queue(JOB, 's7', 'auto', config);
  await store.claim(JOB, 's7', 'owned');
  await store.ready(JOB, 's7', 'owned', proof);
  const held = await reserve('fact_unsure');
  assert.deepEqual([held.submit, held.reason, held.state, held.dueAt, events.length], [false, 'waiting', 'waiting_to_submit', clock.at + 30_000, 0]);
  assert.equal(dueAtOf(await store.read(JOB), config), held.dueAt, 'the next look, not every poll');
  for (let minute = 0; minute < 10; minute += 1) { clock.at += 60_000; await reserve('fact_unsure'); }
  const theirs = await store.read(JOB);
  assert.deepEqual([theirs.state, theirs.mode, theirs.autoConfirmedAt, theirs.uncheckedAnswer, theirs.answerCheck, events.length], ['ready_for_review', 'fill', '', NOTICE, undefined, 0]);
  assert.equal((await reserve('')).submit, false, 'never sent by itself any more');
  const next = nextCheck(null, 0);
  assert.deepEqual([next, nextCheck(next, 599_999)?.since, nextCheck({since: 0, at: 590_000}, 599_999)?.since, nextCheck({since: 0, at: 590_000}, 600_000)], [{since: 0, at: 30_000}, 599_999, 0, null]);
});

test('the check that comes back clean: the Send goes through the whole gate and nothing says "checking" any more', async () => {
  const sections = new Map([['job:📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [];
  const call = storeCall(sections, events);
  const store = createBackgroundApplyStore({}, {call, now: () => 5000, realNow: () => 5000, uuid: () => 'a1', stopped: () => false});
  const config = {mode: 'auto', chosenAt: '2026-12-24T10:00:00Z', autoConfirmedAt: '2026-12-24T10:00:01Z', auto: {waitMin: 0}};
  const proof = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p'};
  await store.queue(JOB, 's7', 'auto', config);
  await store.claim(JOB, 's7', 'owned');
  await store.ready(JOB, 's7', 'owned', proof);
  await store.reserve(JOB, 's7', 'owned', {...proof, notTheirs: 'fact_unsure'}, config);
  assert.ok((await store.read(JOB)).answerCheck);
  assert.equal((await store.reserve(JOB, 's7', 'owned', {...proof, notTheirs: ''}, config)).submit, true);
  assert.deepEqual([(await store.read(JOB)).answerCheck, events.length], [undefined, 1]);
});
