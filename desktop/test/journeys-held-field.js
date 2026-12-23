// A held form's desktop field shortcut follows its session's browser and never reopens a posting.
import assert from 'node:assert/strict';
import {markedKept, theirsOf} from '../lib/kept-theirs.js';
import {kitForForm} from '../../app-core/src/kit-dates.js';
import {oldValues, withoutOurMarks} from '../../extension/tab-pages.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import * as terminals from '../lib/terminals.js';
import {registerApplyHandlers} from '../lib/apply-handlers.js';
import {createBackgroundApplyController} from '../lib/background-apply-controller.js';
import {draftKeeping} from '../lib/draft-keeping.js';
import {createKeptForms} from '../lib/kept-forms.js';
import {settleKept} from '../../app-core/src/kept-recheck.js';

import {keepAnswer} from '../lib/answer-keeping.js';
import {keyOf} from '../renderer/question-filter.js';
import {askedItems} from '../renderer/asked-items.js';
import {pickChoice} from '../lib/server-pages.js';

test('scenario: Open in form passes the exact checklist label to the held session, even with another job tab at the same URL', async t => {
  terminals._reset();
  t.after(() => terminals._reset());
  const handlers = new Map(), opened = [], url = 'https://jobs.example.test/northwind';
  registerApplyHandlers({DEMO: false, ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, storage: {settings: () => ({})}, background: {
    reveal: async (session, label) => { opened.push([session, label]); return {ok: true, found: !!label}; },
  }});
  terminals.startForm({id: 'held', url, company: 'Northwind'});
  terminals.record('held').background = {mode: 'fill', state: 'needs_user_handoff'};

  const review = await handlers.get('reviewFocus')({}, 'held', 'Work location', url);
  assert.deepEqual(opened, [['held', 'Work location']]);
  assert.deepEqual([review.taken, review.went, review.found], [true, 'live', true]);

  terminals.setStage('held', 'window');
  const moved = await handlers.get('reviewFocus')({}, 'held', 'Work location', url);
  assert.equal(moved.went, 'window');
  assert.equal(opened.length, 1, 'the old hidden tab is not used after a move to its own window');
});

test('scenario: Finish in live preview passes the place of one of two fields with the same name, of one with no name and of the letter, and nothing else the window says', async t => {
  terminals._reset();
  t.after(() => terminals._reset());
  const handlers = new Map(), places = [], url = 'https://jobs.example.test/northwind';
  registerApplyHandlers({DEMO: false, ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, storage: {settings: () => ({})}, background: {
    reveal: async (_session, _label, _what, place) => { places.push(place); return {ok: true, found: true}; },
  }});
  terminals.startForm({id: 'held', url, company: 'Northwind'});
  terminals.record('held').background = {mode: 'fill', state: 'needs_user_handoff'};
  const items = askedItems({pending: ['Employer', 'Employer', 'A required field'], asks: [{key: 'e-1', label: 'Employer', type: 'text'}, {key: 'e-2', label: 'Employer', type: 'text'}]});
  for (const place of [...items.map(item => item.place), {letter: true}, null, {key: 'x'.repeat(90), unnamed: 'many', letter: 'yes', selector: '#send'}]) await handlers.get('reviewFocus')({}, 'held', 'Employer', url, 'Northwind', '', place);
  assert.deepEqual(places, [{key: 'e-1'}, {key: 'e-2'}, {unnamed: 1}, {letter: true}, null, {key: 'x'.repeat(40)}]);
});

// A256 (23 Dec 2026, seen live): the list took its own "Other" for "Company careers page", which was called another choice, so the answer counted as refused and the job never reached Send.
test('scenario: the app tells the page that a menu choice is only the list\'s own "Other", never that it means the answer', async () => {
  const said = answer => ({messages: {create: async () => ({stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({searches: [], ...answer})}]})}}), storage = {settings: () => ({}), readText: () => '', writeText: () => {}};
  const ask = {label: 'How did you hear about us?', value: 'Company careers page', options: ['Podcast', 'Other'], searchable: true, tried: ['Company careers page']};
  assert.deepEqual(await pickChoice(storage, ask, {client: said({choice: 'Other', catch_all: true})}), {ok: true, choice: 'Other', catchAll: true, searches: []});
  assert.deepEqual(await pickChoice(storage, ask, {client: said({choice: 'Podcast', catch_all: false})}), {ok: true, choice: 'Podcast', searches: []});
  // Claude review on #5296: an AI that is down is not an AI that says "none of these".
  const down = {messages: {create: async () => { throw new Error('limit reached'); }}}, plain = {...ask, searchable: false};
  assert.deepEqual([await pickChoice(storage, plain, {client: down}), await pickChoice(storage, plain, {client: null}), await pickChoice(storage, plain, {client: said({choice: ''})})],
    [{ok: true, choice: '', unanswered: true}, {ok: true, choice: '', unanswered: true}, {ok: true, choice: ''}]);
});

test('scenario: a held form reconnects to its existing browser before the app has an owner', async () => {
  const calls = [], url = 'https://jobs.example.test/cold';
  const active = {id: 'warm-form', url, background: {state: 'ready_for_review'}};
  const held = {id: 'already-held', url: 'https://jobs.example.test/held', background: {state: 'needs_user_handoff', manualOverride: true}};
  const records = new Map([[active.id, active], [held.id, held]]);
  const controller = createBackgroundApplyController({}, {
    terminals: {record: id => records.get(id), report: () => {}},
    store: {handoff: async (_url, session, owner, reason) => {
      calls.push(['handoff', session, owner, reason]);
      return {session, state: 'needs_user_handoff', mode: 'fill', manualOverride: true};
    }},
    browser: {start: async options => { calls.push(['start', options]); return {owner: 'fixture'}; },
      reveal: async (id, label) => { calls.push(['reveal', id, label]); return {ok: true, found: true}; }},
    token: () => 'fictional-token', port: 4242, log: () => {},
  });
  assert.deepEqual(await controller.reveal('missing', 'Location'), {ok: false});
  assert.deepEqual(calls, [], 'a missing record does not touch the browser');
  assert.deepEqual(await controller.reveal(active.id, 'Location'), {ok: true, found: true});
  assert.deepEqual(await controller.reveal(held.id, 'Notice period'), {ok: true, found: true});
  assert.deepEqual(calls, [
    ['start', {port: 4242, token: 'fictional-token', reuseOnly: true}],
    ['handoff', active.id, 'fixture', 'review_requested'],
    ['reveal', active.id, 'Location'],
    ['reveal', held.id, 'Notice period'],
  ]);
});

test('scenario: a cold reveal reports when its held browser is unavailable and leaves the handoff alone', async () => {
  const item = {id: 'closed', url: 'https://jobs.example.test/closed', background: {state: 'ready_for_review'}};
  const controller = createBackgroundApplyController({}, {
    terminals: {record: id => id === item.id ? item : null},
    store: {handoff: () => assert.fail('there is no page to hand over')},
    browser: {start: async () => null, reveal: () => assert.fail('there is no attached browser')},
    port: 4242, token: () => 'fictional',
  });
  assert.deepEqual(await controller.reveal(item.id, 'Location'), {ok: false, unavailable: true});
});

// The panel's card over the page the person is sent to (extension/panel-yield.js; A113): run as the page runs it, with stand-in boxes.
test('scenario: "Show on form" on a field under the panel folds the card; a field beside it, or words being typed in the card, leave it open', async () => {
  const {readFileSync} = await import('node:fs'), {runInNewContext} = await import('node:vm');
  const at = (left, top) => ({getBoundingClientRect: () => ({left, top, right: left + 100, bottom: top + 30, width: 100, height: 30}), closest: () => null});
  const box = {type: 'textarea', value: '', defaultValue: '', closest: () => null}, window = {};
  let folded = 0;
  const card = {...at(500, 500), isConnected: true, hidden: false, getRootNode: () => ({activeElement: null, host: {}}), querySelectorAll: () => [box], querySelector: () => null};
  runInNewContext(readFileSync(new URL('../../extension/panel-yield.js', import.meta.url), 'utf8'), {window, document: {addEventListener: () => {}}});
  window.__jobadabraPanelYields({card, fold: () => { folded += 1; }});
  assert.equal(window.__jobadabraPanelYield(at(10, 500)), false, 'clear of the card');
  assert.equal(window.__jobadabraPanelYield(at(550, 510)), true);
  box.value = 'half an answer';
  assert.equal(window.__jobadabraPanelYield(at(550, 510)), false, 'nothing typed is folded away');
  assert.equal(folded, 1);
});

// A112: a choice pressed on a closed form lived only in the open drawer, so after a restart it showed unset.
test('scenario: what they pick on a closed form is still theirs after the app restarts, until the application ends', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-pick-'));
  t.after(() => fs.rmSync(folder, {recursive: true, force: true}));
  const app = () => { const kept = createKeptForms(folder); return {kept, drafts: draftKeeping(() => kept.drafts, () => {})}; };
  app().drafts.put('closed-form', 'Do you need a visa?', 'No', 'kept');
  const restarted = app();
  assert.deepEqual(restarted.drafts.of('closed-form'), {'Do you need a visa?': 'No'});
  assert.equal(restarted.kept.read('closed-form'), null, 'a draft never passes for a kept copy of the form');
  restarted.kept.forget('closed-form');
  assert.deepEqual(app().drafts.of('closed-form'), {});
});

// Met live, 22 Dec 2026: a permit question read while it was left for the person was never put to the table after a restart, and the page only offered what came for it.
test('scenario: after a restart, a permit question once left for the person is asked again, and only the table may fill it', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-permit-held-'));
  t.after(() => fs.rmSync(folder, {recursive: true, force: true}));
  const label = 'Do you have a work permit for that country?', job = 'https://jobs.example.test/role/9', url = 'https://jobs.example.test/apply/9#jobpilotto-fill=s9';
  const kept = createKeptForms(folder, {permit: each => each === label});
  kept.save('s9', job, {url, snapshot: {fields: [{type: 'radio', name: 'p', label, value: true, shown: 'Yes', declares: 'held'}], files: []}, storage: {cookies: []}});
  assert.equal(kept.theirsFor(job).values[0].held, true);
  assert.ok(kept.answersFor(url, [{field: 'p', label}], job).answers[0].recheck);
});

// A153, 22 Dec 2026 (met live on 0.9.88): a permit answer kept as "Yes" and left for the person was put to the table; the table could not settle it and its empty answer replaced the "Yes" in the form.
test('scenario: a permit answer the table cannot settle again is offered as it was, kept, and asked again next time', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-permit-keep-'));
  t.after(() => fs.rmSync(folder, {recursive: true, force: true}));
  const label = 'Do you have a valid work permit for the country you are applying to?', job = 'https://jobs.example.test/role/8', url = 'https://jobs.example.test/apply/8#jobpilotto-fill=s8';
  const kept = createKeptForms(folder, {permit: each => each === label});
  kept.save('s8', job, {url, snapshot: {fields: [{type: 'radio', name: 'p', label, value: true, shown: 'Yes', declares: 'held'}], files: []}, storage: {cookies: []}});
  const night = kept.answersFor(url, [{field: 'p', label}], job);
  const body = settleKept({answers: [], rest: [], rechecked: [{field: 'p', label, key: night.answers[0].recheck, replace: true}], held: night.answers}, [{field: 'p', value: '', use: 'propose', declares: 'held', category: 'knockout'}]);
  assert.deepEqual([body.answers[0].value, body.answers[0].use], ['Yes', 'propose']);
  kept.markChecked(url, body.checked, job);
  const next = kept.answersFor(url, [{field: 'p', label}], job).answers[0];
  assert.equal(next.value, 'Yes', 'the answer is still in the form after the check');
  assert.ok(next.recheck, 'and the table is asked again next time');
});

// 22 Dec 2026 (owner: "The saving decision should happen automatically"): the drawer's answers are kept by the app's own verdict, the person is asked nothing; a one-job answer is still there after a restart.
test('scenario: after Continue, a reusable answer is saved for next time and a one-job answer stays with its application, through a restart', async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-autosave-'));
  t.after(() => fs.rmSync(folder, {recursive: true, force: true}));
  const job = 'https://jobs.example.test/role/7', url = 'https://jobs.example.test/apply/7#jobpilotto-fill=s7', notice = 'Notice period', why = 'Why this company?';
  const field = (name, label) => ({type: 'text', name, label, value: 'old', shown: 'old'});
  createKeptForms(folder).save('s7', job, {url, snapshot: {fields: [field('a', notice), field('b', why)], files: []}, storage: {cookies: []}});
  const verdicts = {[keyOf(notice)]: {reuse: 'reusable', sensitive: false, person_only: false}, [keyOf(why)]: {reuse: 'one_job', sensitive: false, person_only: false}};
  const storage = {settings: () => ({questionVerdicts: verdicts})}, saved = [], lines = [];
  const deps = () => ({remember: async (_, question) => { saved.push(question); return {ok: true}; }, forms: createKeptForms(folder), log: (...args) => lines.push(args)});
  assert.deepEqual(await keepAnswer(storage, notice, 'One month', 's7', deps()), {ok: true, saved: true});
  assert.deepEqual(await keepAnswer(storage, why, 'I like it', 's7', deps()), {ok: true, saved: false, here: true});
  assert.deepEqual(saved, [notice], 'only the reusable one became a standard answer');
  assert.equal(JSON.stringify(createKeptForms(folder).keptAnswers('s7')).includes('I like it'), true, 'the one-job answer is still with its application after a restart');
  assert.equal(lines.length, 2, 'one log line each');
});

// A157, 22 Dec 2026 (met live on 0.9.89, Nebius): a sponsorship question left open stayed open after every restart, because the work table is not a saved line; it is now asked again.
test('scenario: a sponsorship question left open on a restored form goes back to the answer call', async () => {
  const {openAgain} = await import('../../app-core/src/kept-open.js');
  const label = 'If hired, will you require immigration assistance or employer sponsorship?', field = {field: 's', label, type: 'select'};
  const known = {answers: [], rest: [field], open: [{field: 's', label, answer: null, facts: []}]};
  const back = await openAgain({isPermit: each => each === label}, known, {context: async () => ({}), client: null});
  assert.deepEqual(back.rest.map(each => each.field), ['s'], 'asked again, so the table answers it');
  assert.ok(!(back.stays || []).includes('s'), 'not kept open');
});

// A146, 22 Dec 2026 (owner: "track it down exactly how did we get/reach that job"): "How did you first hear about this job?" is typed only when it names the source the search recorded for that job, whatever fact the answer named; otherwise it is left for the person.
test('scenario: how-did-you-hear is typed from the job\'s recorded source and left open when none is true', async () => {
  const {floorJobSource} = await import('../../app-core/src/answer-facts.js');
  const options = ['Example Board', 'LinkedIn', 'Other'], given = (value, fact) => ({field: 'h', value, use: 'fill', fact, first_heard: true, category: 'normal'});
  assert.equal(floorJobSource(given('Example Board', 'job_source'), options, 'Example Board').value, 'Example Board');
  for (const [value, fact, via] of [['LinkedIn', 'job_source', 'Example Board'], ['LinkedIn', 'none', 'Example Board'], ['Example Board', 'none', '']]) {
    const out = floorJobSource(given(value, fact), options, via);
    assert.deepEqual([out.value, out.use], ['', 'propose'], `${value} (${fact}, source "${via}") is left for the person`);
  }
});

// A157, 22 Dec 2026 (met live on 0.9.93, Nebius): with the form's Location unanswered the sponsorship question was held and picking Location asked nothing again.
test('scenario: a permit question waiting for Location says so in the drawer and is answered once Location is picked', async () => {
  const {permitWait} = await import('../../extension/permit-wait.js');
  const {askedItems} = await import('../renderer/asked-items.js');
  const label = 'Will you require employer sponsorship?', row = {field: 's', label, type: 'select', options: ['Yes', 'No']};
  const open = askedItems({pending: [label], asks: [{label, type: 'select', options: ['Yes', 'No']}], reasons: [{label, reason: 'no_answer', waitsFor: 'Location'}]});
  assert.deepEqual([open[0].waitsFor, open[0].options], ['Location', ['Yes', 'No']], 'the line, with Yes and No still there to press');
  const shown = {location: ''}, kept = {}, filled = [];
  const wait = permitWait({read: async () => shown, typing: async () => false, hold: async () => {}, store: {get: async key => kept[key], set: async (key, value) => { kept[key] = value; }},
    ask: async () => ({answers: [{field: 's', use: 'fill', computed: 'work_table', value: 'No'}]}), fill: async (_tab, name, value) => { filled.push([name, value]); return {ok: true}; }});
  await wait.note({id: 1}, [{field: 's', waits_on: 'location'}], [row], {location: 'Location'});
  await wait.again({id: 1});
  assert.deepEqual(filled, []);
  shown.location = 'Zurich';
  await wait.again({id: 1});
  assert.deepEqual(filled, [[label, 'No']]);
});

// A208, 22 Dec 2026 (met live on 0.9.97; owner: "we implemented 'Solve the check' inside the drawer"): the press opened the page at its top. What to show now goes the whole way to the held page.
test('scenario: "Solve the check" asks the held page itself to show its check, a field press names its field, and no other word gets through', async t => {
  terminals._reset();
  t.after(() => terminals._reset());
  const handlers = new Map(), shown = [], url = 'https://jobs.example.test/check';
  terminals.startForm({id: 'check', url, company: 'Northwind'});
  terminals.record('check').background = {mode: 'fill', state: 'needs_user_handoff', reason: 'captcha', manualOverride: true};
  const background = createBackgroundApplyController({}, {terminals, store: {}, port: 4242, token: () => 'fictional', log: () => {},
    browser: {start: async () => ({owner: 'fixture'}), reveal: async (...asked) => { shown.push(asked); return true; }}});
  registerApplyHandlers({DEMO: false, ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, storage: {settings: () => ({})}, background});
  const press = (...rest) => handlers.get('reviewFocus')({}, 'check', ...rest);
  assert.deepEqual([(await press('', url, 'Northwind', 'check')).taken, shown.at(-1)], [true, ['check', '', 'check', null]]);
  await press('Notice period', url, 'Northwind');
  assert.deepEqual(shown.at(-1), ['check', 'Notice period', '', null]);
  await press('', url, 'Northwind', 'submit');
  assert.deepEqual(shown.at(-1), ['check', '', '', null], 'only the check can be asked for');
});

// A201, 22 Dec 2026 (met live on 0.9.97): the page waited for a consent its site had not marked required, and the drawer had no box for it.
test('scenario: a form that waits only for a consent asks that one question in the drawer, unticked', async () => {
  const {askedItems} = await import('../renderer/asked-items.js');
  const label = 'I agree to the terms and conditions of the board and confirm that I have read the privacy notice';
  const state = {left: 0, pending: [], missing: [], manual: [], needs: label, asks: [{key: 'k1', label, type: 'checkbox', agreement: true, required: false, text: label, links: []}]};
  const [one, ...others] = askedItems(state);
  assert.deepEqual([one.label, one.kind, one.suggested || '', others.length], [label, 'tick', '', 0]);
});

// A229 (seen live 23 Dec 2026): the earlier fill put our own open-question mark back on the form.
test('scenario: A229, a kept mark is left out of what a refill puts back, whoever wrote it', () => {
  const each = (field, label, value, mine = false) => ({field, label, answer: {value, mine, declares: 'none', use: 'fill'}});
  const kept = {answers: [each('q1', 'Expected day rate', '❓'), each('q2', 'Notice', 'One month (guess)', true), each('q3', 'Company', 'Acme', true)], cleared: []};
  assert.deepEqual(theirsOf(kept).map(value => value.field), ['q3']);
  assert.deepEqual(markedKept(kept), ['Expected day rate', 'Notice']);
});

// A230 (seen live 23 Dec 2026): a kit drafted on 22 Dec still named 1 November 2026 as the earliest start date.
test('scenario: A230, a drafted start date that has passed is asked again, never typed from the kit', () => {
  const kit = {answers: [{field: 'q1', question: 'Availability', answer: 'Earliest start date 1st of November 2026'}, {field: 'q2', question: 'Company', answer: 'Acme'}]};
  const served = kitForForm(kit, Date.parse('2026-12-23T10:00:00Z')).answers, said = [];
  assert.deepEqual(withoutOurMarks(served, (question, why) => said.push([question, why])).map(each => each.field), ['q2']);
  assert.deepEqual([oldValues(served), said], [['Earliest start date 1st of November 2026'], [['Availability', 'old date']]]);
});
