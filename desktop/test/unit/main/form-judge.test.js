// The AI's readiness judgment on an application form (lib/form-judge.js): fixed answers, a control only if the page lists it, no AI means no answer, no typed value is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {judgeForm} from '../../../lib/form-judge.js';
import {decideAccountJudge} from '../../../lib/server-pages.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const page = {url: 'https://jobs.example.ch/apply/1?token=SECRET', title: 'Postuler', headings: ['Postuler'],
  controls: [{type: 'text', label: 'Prénom', required: true, state: 'filled', value: 'Ada'}, {type: 'select', label: 'Formule d\'appel', required: true, state: 'filled'}],
  buttons: ['Lire et accepter la déclaration de confidentialité', 'Envoyer'], texts: ['La déclaration est obligatoire'], frames: []};
const fake = (answer, seen = []) => ({messages: {create: async body => { seen.push(body); return {content: [{type: 'text', text: JSON.stringify(answer)}], stop_reason: 'end_turn'}; }}});

test('a consent that is a LINK is what the panel\'s count cannot see: the AI says needs_person and names it, from what the page lists', async () => {
  const seen = [];
  const got = await judgeForm(fake({answer: 'needs_person', needs: 'lire et accepter la déclaration de confidentialité', needs_kind: 'consent', confidence: 0.9}, seen), page);
  assert.deepEqual([got.answer, got.needs, got.needsKind], ['needs_person', 'Lire et accepter la déclaration de confidentialité', 'consent']);
  const sent = JSON.stringify(seen[0]);
  assert.ok(!sent.includes('Ada') && !sent.includes('SECRET'), 'no typed value and no query string reach the model');
  assert.ok(sent.includes('La déclaration est obligatoire'));
});

test('ready is ready; a control the page does not list is dropped; an answer outside the fixed ones, or no AI, is an error', async () => {
  assert.equal((await judgeForm(fake({answer: 'ready', needs: '', needs_kind: '', confidence: 0.9}), page)).answer, 'ready');
  assert.equal((await judgeForm(fake({answer: 'needs_person', needs: 'Made-up control', needs_kind: 'field', confidence: 0.9}), page)).needs, '');
  assert.equal((await judgeForm(fake({answer: 'created', needs: '', needs_kind: '', confidence: 0.9}), page)).error, 'not an answer');
  assert.equal((await judgeForm(null, page)).error, 'no AI');
});

test('the route answers phase "form" with the form judge, never the account one', async () => {
  const calls = [];
  const answer = await decideAccountJudge({}, {phase: 'form', sketch: page}, {client: fake({answer: 'needs_person', needs: 'Envoyer', needs_kind: 'other', confidence: 0.8}, calls)});
  assert.deepEqual([answer.ok, answer.answer, answer.needs], [true, 'needs_person', 'Envoyer']);
  assert.ok(JSON.stringify(calls[0]).includes('JOB APPLICATION form'));
});

// Multi-step forms (owner, 8 Oct 2026: approved): the AI names the control that goes on to the next step, for this page state only.
const steps = {...page, buttons: ['Retour', 'Continuer', 'Envoyer']};
test('a middle step keeps the next control the page lists; a final step, an invented control or a field label never', async () => {
  const ask = answer => judgeForm(fake({answer: 'ready', needs: '', needs_kind: '', confidence: 0.9, ...answer}), steps);
  assert.deepEqual(await ask({step: 'middle', next_control: 'continuer'}).then(a => [a.step, a.nextControl]), ['middle', 'Continuer']);   // the page's own wording
  assert.equal((await ask({step: 'final', next_control: 'Envoyer'})).nextControl, '');
  assert.equal((await ask({step: 'middle', next_control: 'Next step'})).nextControl, '');       // not on the page
  assert.equal((await ask({step: 'middle', next_control: 'Prénom'})).nextControl, '');          // a field, not a button
  assert.equal((await ask({step: 'maybe', next_control: 'Continuer'})).step, 'unsure');
});

test('a ready final step names the page\'s own sending button; any other answer, an invented button or a field label never does', async () => {
  const ask = answer => judgeForm(fake({answer: 'ready', needs: '', needs_kind: '', confidence: 0.9, ...answer}), steps);
  assert.equal((await ask({step: 'final', submit_control: 'envoyer'})).submitControl, 'Envoyer');   // the page's own wording
  assert.equal((await ask({step: 'middle', submit_control: 'Envoyer'})).submitControl, '');
  assert.equal((await ask({answer: 'needs_person', needs: 'Prénom', step: 'final', submit_control: 'Envoyer'})).submitControl, '');   // one naming nothing needed: the test below
  assert.equal((await ask({step: 'final', submit_control: 'Submit application'})).submitControl, '');   // not on the page
  assert.equal((await ask({step: 'final', submit_control: 'Prénom'})).submitControl, '');              // a field, not a button
  assert.equal((await ask({step: 'final'})).submitControl, '');                                         // a stored answer without it
  const seen = [];
  await judgeForm(fake({answer: 'ready', step: 'final', submit_control: 'Envoyer', confidence: 0.9}, seen), steps);
  assert.ok(seen[0].output_config.format.schema.required.includes('submit_control'));
  assert.match(seen[0].system, /submit_control/);
});

test('the route passes a middle step\'s control on and has no mode: there is no setting to say otherwise', async () => {
  const client = fake({answer: 'ready', needs: '', needs_kind: '', confidence: 0.9, step: 'middle', next_control: 'Continuer'});
  const answer = await decideAccountJudge({settings: () => ({})}, {phase: 'form', sketch: steps}, {client});
  assert.deepEqual([answer.nextControl, answer.step, 'nextMode' in answer], ['Continuer', 'middle', false]);
});

test('alternatives (Upload CV / Copy and paste CV / LinkedIn) are one need, and a middle step is judged on its own: the rule is in the AI\'s instructions', async () => {
  const seen = [];
  await judgeForm(fake({answer: 'ready', needs: '', needs_kind: '', confidence: 0.9, step: 'middle', next_control: 'Continue'}, seen), {...steps});
  assert.match(seen[0].system, /alternatives/);
  assert.match(seen[0].system, /judge only what THIS step needs/);
});

test('under the e2e capture the form judge\'s ask is kept for the replay to compare with: the sketch, scrubbed (no typed value, no query), and the fixed answer', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-judge-capture-')), before = process.env.LIVE_CAPTURE_DIR;
  process.env.LIVE_CAPTURE_DIR = dir;
  try {
    await decideAccountJudge({}, {phase: 'form', sketch: page}, {client: fake({answer: 'needs_person', needs: 'Envoyer', needs_kind: 'other', confidence: 0.8})});
  } finally { if (before === undefined) delete process.env.LIVE_CAPTURE_DIR; else process.env.LIVE_CAPTURE_DIR = before; }
  const [call] = JSON.parse(fs.readFileSync(path.join(dir, 'ai-calls.json'), 'utf8'));
  assert.equal(call.route, '/extension/account-judge');
  assert.equal(call.request.phase, 'form');
  assert.deepEqual(call.request.sketch.controls.map(item => [item.label, item.state]), [['Prénom', 'filled'], ['Formule d\'appel', 'filled']], 'the control states are what the replay must restore');
  const text = JSON.stringify(call);
  assert.ok(!text.includes('Ada') && !text.includes('SECRET'), 'no typed value, no query');
  assert.equal(call.answer.answer, 'needs_person');
});

// After the fill (11 Oct 2026, a site dialog "your filled fields may be replaced, continue?" sat over the form and the judge said needs_person about a field behind it):
// a fourth fixed answer, blocked, with a kind the code validates; the page's own layers and covered controls are structure the AI is shown.
const covered = {...page, onTop: {shape: 'dialog', role: 'dialog', text: 'Vos champs peuvent être remplacés. Continuer ?', buttons: ['Annuler', 'Continuer']}};
test('bot_check: the judge says whether the page asks for a robot check; one that is not passed is never "ready"; no word about it stays unknown', async () => {
  const seen = [];
  const asked = answer => judgeForm(fake({answer: 'ready', needs: '', needs_kind: '', step: 'final', confidence: 0.9, ...answer}, seen), page);
  assert.equal((await asked({bot_check: false})).botCheck, false);
  const robot = await asked({bot_check: true});
  assert.equal(robot.botCheck, true);
  assert.equal(robot.answer, 'needs_person', 'a ready that carries a robot check is the person\'s to finish');
  assert.equal('botCheck' in await asked({}), false, 'an answer without the field is not read as "no check"');
  assert.match(seen[0].system, /bot_check/, 'the question is in the instructions');
  assert.ok(seen[0].output_config.format.schema.required.includes('bot_check'));
});

test('blocked: a dialog over the form is its own answer, with a kind from the fixed list (anything else is "overlay"), never a needed control', async () => {
  const seen = [];
  const got = await judgeForm(fake({answer: 'blocked', blocked_kind: 'dialog', needs: 'Prénom', needs_kind: 'field', confidence: 0.9}, seen), covered);
  assert.deepEqual([got.answer, got.blockedKind, got.needs], ['blocked', 'dialog', '']);
  assert.equal((await judgeForm(fake({answer: 'blocked', blocked_kind: 'banner words', confidence: 0.9}), covered)).blockedKind, 'overlay');
  for (const kind of ['dialog', 'error', 'overlay', 'gone']) assert.equal((await judgeForm(fake({answer: 'blocked', blocked_kind: kind, confidence: 0.8}), covered)).blockedKind, kind);
  assert.equal((await judgeForm(fake({answer: 'ready', blocked_kind: 'dialog', confidence: 0.8}), page)).blockedKind, '', 'a kind only goes with blocked');
  const sent = JSON.stringify(seen[0]);
  assert.ok(sent.includes('Vos champs peuvent être remplacés') && sent.includes('ON TOP of the form'), 'the page\'s layers and covered controls reach the model');
  assert.match(seen[0].system, /blocked/);
});

test('a page with no layer and no covered control sends neither line', async () => {
  const seen = [];
  await judgeForm(fake({answer: 'ready', needs: '', needs_kind: '', confidence: 0.9}, seen), page);
  assert.ok(!JSON.stringify(seen[0].messages).includes('ON TOP') && !JSON.stringify(seen[0].messages).includes('ON TOP'));
});

test('the route passes blocked and its kind on', async () => {
  const answer = await decideAccountJudge({}, {phase: 'form', sketch: covered}, {client: fake({answer: 'blocked', blocked_kind: 'dialog', needs: '', needs_kind: '', confidence: 0.9})});
  assert.deepEqual([answer.answer, answer.blockedKind], ['blocked', 'dialog']);
});

test('the judge also says whether a login wall or an account to create stands in the way (for the apply triage read)', async () => {
  const got = await judgeForm(fake({answer: 'needs_person', needs: '', needs_kind: '', login_wall: true, account_to_create: false, bot_check: false, confidence: 0.9}), page);
  assert.deepEqual([got.loginWall, got.accountCreation], [true, false]);
});

test('a judge answer without the login and account fields leaves them unknown, never false', async () => {
  const got = await judgeForm(fake({answer: 'ready', needs: '', needs_kind: '', bot_check: false, confidence: 0.9}), page);
  assert.equal('loginWall' in got || 'accountCreation' in got, false);
});

test('the route passes the login and account flags on, and leaves them out when the judge gave none', async () => {
  const said = await decideAccountJudge({}, {phase: 'form', sketch: covered}, {client: fake({answer: 'needs_person', needs: '', needs_kind: '', bot_check: false, login_wall: true, account_to_create: false, confidence: 0.9})});
  assert.deepEqual([said.loginWall, said.accountCreation], [true, false]);
  const silent = await decideAccountJudge({}, {phase: 'form', sketch: covered}, {client: fake({answer: 'ready', needs: '', needs_kind: '', bot_check: false, confidence: 0.9})});
  assert.equal('loginWall' in silent || 'accountCreation' in silent, false);
});

// The shape met live (A100, 21 Dec 2026): every required answer in, two optional questions empty.
const optional = {url: 'https://jobs.example.test/apply', controls: [{type: 'text', label: 'Name', required: true, state: 'filled'}, {type: 'radio', label: 'Right to work?', required: true, state: 'checked'},
  {type: 'combobox', label: 'How did you first find out about this position?', required: false, state: 'empty'}, {type: 'textarea', label: 'Follow-up (OPTIONAL one sentence)', required: false, state: 'empty'}], buttons: ['Submit Application']};
const inTurn = (answers, seen) => ({messages: {create: async body => { seen.push(body); return {content: [{type: 'text', text: JSON.stringify(answers[Math.min(seen.length, answers.length) - 1])}], stop_reason: 'end_turn'}; }}});
const vague = {answer: 'needs_person', needs: '', needs_kind: 'choice', step: 'final', confidence: 0.9}, fine = {answer: 'ready', needs: '', needs_kind: '', step: 'final', submit_control: 'Submit Application', confidence: 0.95};

test('a needs_person that names nothing, or an empty optional question, is asked once more with the open list', async () => {
  for (const needs of ['', 'Where did you hear of us']) {
    const seen = [], got = await judgeForm(inTurn([{...vague, needs}, fine], seen), optional);
    assert.deepEqual([got.answer, got.submitControl, got.reasked, seen.length], ['ready', 'Submit Application', true, 2], needs);
    assert.match(seen[1].messages[0].content, /Controls still open:\n- combobox · How did you first find out[^\n]*not marked required/);
    assert.equal(got.unlisted, needs === 'Where did you hear of us' ? needs : undefined);
  }
});

test('still unable to say what: unsure, never ready by the code; a second answer that names a control stands', async () => {
  const seen = [], unsure = await judgeForm(inTurn([vague, vague], seen), optional);
  assert.deepEqual([unsure.answer, unsure.needs, unsure.needsKind, unsure.submitControl, seen.length], ['unsure', '', '', '', 2]);
  assert.equal(unsure.unnamed, true);
  const named = await judgeForm(inTurn([vague, {...vague, needs: 'Name'}], []), optional);
  assert.deepEqual([named.answer, named.needs, named.unnamed], ['needs_person', 'Name', undefined], 'a required one it names stands');
});

test('a needs_person that says what, or a robot check, is asked once', async () => {
  for (const answer of [{...vague, needs: 'Name'}, {...vague, bot_check: true}, {...vague, login_wall: true}, {...vague, needs_kind: 'consent'}, {...vague, needs: 'How did you first find out about this position?'}]) {
    const seen = [];
    await judgeForm(inTurn([answer], seen), optional);
    assert.equal(seen.length, 1, JSON.stringify(answer));
  }
});

// To the screen (coordinator 27, 22 Dec 2026): the job reaches Ready with its Send; an automatic one, or a required field still open, does not.
async function held(mode, requiredComplete, answers) {
  const url = 'https://jobs.example.test/apply', app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [];
  const call = async (_storage, entity, method, args) => ({'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
    'events.list': () => events, 'events.add': () => { events.push(args); }})[`${entity}.${method}`]?.() ?? null;
  const store = createBackgroundApplyStore({}, {call, now: () => 1e12, realNow: () => 1e12, uuid: () => 'attempt'});
  await store.queue(url, 's1', mode, {mode, chosenAt: 'c', ...(mode === 'auto' ? {autoConfirmedAt: 'a'} : {})});
  await store.claim(url, 's1', 'o1');
  const judged = await judgeForm(inTurn(answers, []), optional);
  return store.ready(url, 's1', 'o1', {...judged, signature: 'sig', requiredComplete, safe: true, pageCurrent: true});
}
test('two empty optional questions: the person gets Ready with the page\'s Send; Full automation and an open required field do not', async () => {
  const twice = [vague, {...vague, submit_control: 'Submit Application'}];
  for (const answers of [twice, [vague, fine]]) {
    const state = await held('fill', true, answers);
    assert.deepEqual([state.state, state.submitControl], ['ready_for_review', 'Submit Application']);
  }
  for (const [mode, complete, answers] of [['auto', true, twice], ['auto', true, [vague, fine]], ['fill', false, twice]]) {
    const state = await held(mode, complete, answers);
    assert.deepEqual([state.state, state.reason], ['needs_user_handoff', 'incomplete_or_uncertain'], `${mode} ${complete}`);
  }
});

test('a second ask that fails leaves the first answer; a file in doubt is not asked again; an address in a made-up label is masked', async () => {
  let asks = 0;
  const failing = {messages: {create: async () => { if (++asks > 1) throw new Error('429'); return {content: [{type: 'text', text: JSON.stringify(vague)}], stop_reason: 'end_turn'}; }}};
  assert.equal((await judgeForm(failing, optional)).answer, 'needs_person');
  const beside = {...optional, controls: [...optional.controls, {type: 'file', label: 'CV', required: true, state: 'filled', beside: 'File too large'}]}, seen = [];
  const refused = await judgeForm(inTurn([{...vague, file_state: 'too_large'}, fine], seen), beside);
  assert.deepEqual([refused.answer, refused.needs, seen.length], ['needs_person', 'CV', 1]);
  assert.equal((await judgeForm(inTurn([{...vague, needs: 'Mail ada@example.test or 0041 791234567'}, fine], []), optional)).unlisted, 'Mail … or … …');
});


// Why (24 Dec 2026, A314, seen live): the option a person did not choose was named as missing, and a complete form got no Send.
test('an answered choice question is one line with its question; the option not chosen is never shown, and naming it is naming nothing', async () => {
  const radio = (label, state) => ({type: 'radio', label, required: false, state, of: 'Will you need visa sponsorship?', answered: true});
  const form = {...page, controls: [...page.controls, radio('No, I already have the right to work there', 'unchecked'), radio('Yes, I would need sponsorship', 'checked')], buttons: ['Envoyer']};
  const seen = [], ready = {answer: 'ready', needs: '', needs_kind: '', step: 'final', submit_control: 'Envoyer', confidence: 0.95, bot_check: false};
  const got = await judgeForm(fake(ready, seen), form);
  const sent = seen[0].messages[0].content;
  assert.ok(!sent.includes('No, I already have the right to work there'), 'the option not chosen is not listed');
  assert.match(sent, /- radio · Yes, I would need sponsorship · an option of the question "Will you need visa sponsorship\?" · checked/);
  assert.deepEqual([got.answer, got.submitControl], ['ready', 'Envoyer']);
  // The judge names it all the same (from memory of such forms): that is naming nothing listed, so it is asked once more with the open controls, and may then say ready.
  const asks = [], answers = [{answer: 'needs_person', needs: 'No, I already have the right to work there', needs_kind: 'choice', step: 'final', confidence: 0.95, bot_check: false}, ready];
  const again = await judgeForm({messages: {create: async body => { asks.push(body); return {content: [{type: 'text', text: JSON.stringify(answers[asks.length - 1])}], stop_reason: 'end_turn'}; }}}, form);
  assert.deepEqual([asks.length, again.answer, again.submitControl, again.reasked, again.namedNotChosen], [2, 'ready', 'Envoyer', true, true], 'and the log can say what it named');
  // Not answered: every option is listed, and one of them may be named.
  const open = {...form, controls: form.controls.map(item => (item.type === 'radio' ? {...item, state: 'unchecked', answered: false} : item))};
  const needs = await judgeForm(fake({answer: 'needs_person', needs: 'Yes, I would need sponsorship', needs_kind: 'choice', step: 'final', confidence: 0.9, bot_check: false}), open);
  assert.deepEqual([needs.answer, needs.needs, needs.namedNotChosen], ['needs_person', 'Will you need visa sponsorship?', undefined], 'the person is asked the question, not one option\'s words');
});
