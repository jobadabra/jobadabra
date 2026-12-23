// The one next step of a Needs you row and its section (renderer/next-step.js; owner's rule of 20 Dec 2026, via coordinator 27). Pure.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {SECTIONS, STEPS, buttonOf, jobStep, lineOf, needSections, nextStep, readyStep, sectionOf} from '../../../renderer/next-step.js';
import {askedItems} from '../../../renderer/asked-items.js';
import {missingOf} from '../../../lib/triage-match.js';
import {consentMatch} from '../../../renderer/apply-triage-mode.js';
import {keyOf} from '../../../renderer/question-filter.js';
import {chipOf} from '../../../renderer/apply-triage-pick.js';
import {SUPPORTED_LOCALES, setLocale, t} from '../../../i18n/index.js';
import {FILE_NOT_IN} from '../../../lib/background-apply-words.js';

const held = (reason, more = {}) => ({id: reason, kind: 'form', status: 'input', background: {mode: 'fill', state: reason.startsWith('captcha_') ? 'manual_submit_required' : 'needs_user_handoff', reason, ...more}});
const stepOf = (item, facts) => nextStep(item, facts)[0];

test('a captcha says solve the check and a sign-in wall says sign in, never "finish the form"', () => {
  for (const reason of ['captcha_runtime', 'captcha_preflight', 'bot_check_unknown']) assert.equal(stepOf(held(reason)), 'SolveCheck', reason);
  assert.equal(stepOf(held('sign_in_required')), 'SignIn');
});

test('a Submit pressed with no confirmation asks whether it was sent, whatever else is known: no other step may send it twice', () => {
  for (const more of [{}, {kept: true}, {kept: false}]) assert.equal(stepOf(held('submission_outcome_unknown', more), {gone: true, left: 2, ticks: 2, ready: true}), 'ConfirmSent', JSON.stringify(more));
});

test('a stopped or closed form always says Continue, and its line says whether answers were kept', () => {
  for (const reason of ['stopped', 'cancelled', 'app_closed', 'app_updated']) {
    assert.equal(stepOf(held(reason, {kept: true})), 'Continue', reason);
    for (const kept of [false, undefined]) assert.deepEqual([stepOf(held(reason, {kept})), lineOf(nextStep(held(reason, {kept}))).endsWith('with your saved answers and CV') || reason === 'stopped'], ['Continue', true], `${reason}, kept ${kept}`);
  }
});

test('one agreement left is a tick; an agreement beside questions is one more question', () => {
  const item = held('incomplete_or_uncertain');
  assert.deepEqual(nextStep(item, {left: 1, form: {pending: [], manual: ['I agree']}}), ['Tick', {question: 'I agree', count: 1}]);
  assert.deepEqual(nextStep(item, {left: 3, form: {pending: ['Notice period', 'Salary']}}), ['AnswerNamed', {question: 'Notice period', count: 1}]);
});

test('fields left that no one can name are finished on the form, never an Answer button with nothing to answer', () => {
  assert.deepEqual(nextStep(held('incomplete_or_uncertain'), {left: 2}), ['FinishForm', {count: 2}]);
  assert.equal(stepOf({id: 'c', kind: 'form', status: 'done', inChrome: true}, {left: 2}), 'Answer', 'a form in Chrome keeps its count');
});

test('a file the page never confirmed is the one step, after the questions and never beside a file the person chose', () => {
  const cv = extra => held('incomplete_or_uncertain', {held: [FILE_NOT_IN], ...extra});
  assert.deepEqual(nextStep(cv()), ['CheckFiles', {}]);
  assert.deepEqual(nextStep(cv(), {left: 1}), ['CheckFiles', {}], 'a field left with no name is the file itself');
  assert.deepEqual(nextStep(cv(), {ready: true}), ['CheckFiles', {}], 'a form that reads as ready is not sent without its file');
  assert.equal(nextStep(cv(), {form: {pending: ['Notice period']}})[0], 'AnswerNamed');
  assert.notEqual(nextStep(cv({fileLeft: 'cv.pdf'}))[0], 'CheckFiles', 'one line for one thing');
  for (const word of ['letter_pending', 'password_field', 'unread_draft']) assert.equal(stepOf(held('incomplete_or_uncertain', {held: [word]})), stepOf(held('incomplete_or_uncertain')), word);
  assert.notEqual(nextStep(cv(), {closed: true})[0], 'CheckFiles', 'a closed page has no file to look at');
  assert.equal(stepOf(cv({attempt: 'a1', reason: 'submission_outcome_unknown'})), 'ConfirmSent', 'a pressed Submit still comes first');
  assert.deepEqual([lineOf(['CheckFiles', {}]), buttonOf(['CheckFiles', {}])], ['Check that your files are attached', 'Finish the form']);
});

// Why (20 Dec 2026, coordinator 27): both can hold for one job. The person's own file wins, in Needs you and in Ready to send, so a job never asks about its files twice.
test('a file the person chose and one the page never confirmed: only the person\'s own file is named', () => {
  const both = (fileLeft, more = {}) => held('incomplete_or_uncertain', {held: [FILE_NOT_IN], fileLeft, ...more});
  for (const facts of [{}, {left: 1}, {ready: true}]) assert.deepEqual(nextStep(both('cv.pdf'), facts), ['CheckFile', {name: 'cv.pdf'}]);
  assert.deepEqual(nextStep(both(true)), ['CheckFileAny', {}], 'no name is known');
  const wasReady = {readyToSendAt: 5};
  assert.deepEqual(readyStep(both('cv.pdf', wasReady)), ['CheckFile', {name: 'cv.pdf'}]);
  assert.deepEqual(readyStep(both('cv.pdf', {...wasReady, state: 'ready_for_review'})), ['CheckFile', {name: 'cv.pdf'}]);
  const ready = fileLeft => both(fileLeft, {...wasReady, state: 'ready_for_review'});
  assert.deepEqual(readyStep(ready(undefined)), ['CheckFiles', {}], 'a filled form without a file we had');
  assert.equal(readyStep(ready(undefined), {sending: true})[0], 'Sending', 'their Submit is already pressed');
  assert.deepEqual(nextStep(both(undefined)), ['CheckFiles', {}], 'their file dealt with: the page\'s hold is what is left');
});

test('a closed posting is not a form to finish', () => assert.equal(stepOf(held('posting_gone')), 'PostingClosed'));

test('every step a row can get has a section: the ones turnAction names, and this file\'s own', () => {
  const source = fs.readFileSync(new URL('../../../renderer/pipeline-stage.js', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('const answerOr'), source.indexOf('export function nextLine'));   // turnAction and the helpers above it
  const named = [...new Set([...body.matchAll(/'([A-Z][A-Za-z]+)'/g)].map(found => found[1]))];
  assert.ok(named.length >= 10, `read ${named.length} steps from turnAction: ${named.join(', ')}`);
  for (const step of [...named, ...STEPS]) assert.ok(SECTIONS.includes(sectionOf(step)), step);
  assert.throws(() => sectionOf('Unheard'), /no section/);
});

test('the sections go from the easiest to the hardest, each job once, an empty section left out', () => {
  const entry = (id, step, fit) => ({item: {id}, step, fit});
  const entries = [entry('restart', ['Continue', {}], 95), entry('unsure', ['ConfirmSent', {}], 40), entry('three', ['Answer', {count: 3}], 90), entry('one-low', ['Answer', {count: 1}], 60),
    entry('one-high', ['Answer', {count: 1}], 80), entry('sign', ['SignIn', {}], undefined), entry('check', ['SolveCheck', {}], 70)];
  const found = needSections(entries).map(({name, rows}) => [name, rows.map(({item}) => item.id)]);
  assert.deepEqual(found, [['one', ['check', 'sign']], ['answer', ['one-high', 'one-low', 'three']], ['restart', ['unsure', 'restart']]]);
  assert.deepEqual(needSections([entries[0]]).map(({name}) => name), ['restart']);
  assert.deepEqual(needSections([]), []);
});

// Why-changed: it sat under Check or restart (owner, 21 Dec 2026) — owner, 22 Dec 2026, asked with choices: "Own section": a last section "Not started yet".
test('A117: a job that was only checked sits in its own last section, never beside an interrupted application', () => {
  const reads = ['unknown', 'posting', 'frame', 'check'].map(why => ({eligible: true, captcha: false, login: false, accountCreation: false, simple: false, why, questions: []}));
  const unknown = reads.map(read => ({item: {id: read.why}, step: jobStep(read), fit: 95}));
  const final = {item: {id: 'final'}, step: nextStep({kind: 'form', status: 'done'}, {ready: true}), fit: 70};
  assert.equal(final.step[0], 'ReviewSubmit');
  assert.ok(unknown.every(({step}) => lineOf(step) === 'Not started yet'));
  assert.deepEqual(needSections([...unknown, final]).map(({name, rows}) => [name, rows.map(({item}) => item.id)]), [
    ['one', ['final']],
    ['start', ['unknown', 'posting', 'frame', 'check']],
  ]);
});

test('A117: an interrupted application and a job never started are two sections, the never started one last', () => {
  const sections = needSections([{item: {id: 'new'}, step: ['Apply', {}], fit: 99}, {item: {id: 'cut'}, step: ['Continue', {}], fit: 10}]);
  assert.deepEqual(sections.map(({name, rows}) => [name, rows.map(({item}) => item.id)]), [['restart', ['cut']], ['start', ['new']]]);
});

test('every step has a button and a line in every language, never a raw key', () => {
  const samples = STEPS.flatMap(step => (['AnswerNamed', 'StillAsks'].includes(step) ? [[step, {question: 'Notice period', count: step === 'StillAsks' ? 1 : 0}], [step, {question: 'Notice period', count: 2}]] : [[step, {count: 2, name: 'cv.pdf', ...(step === 'OpenBrowser' ? {ending: 'no-form'} : {})}], ...(step === 'Continue' ? [[step, {fresh: true}]] : [])]));
  try {
    for (const locale of SUPPORTED_LOCALES) {
      setLocale(locale);
      for (const step of samples) for (const words of [buttonOf(step), lineOf(step)]) assert.ok(words && !/pagesNextStep|[{}]/.test(words), `${locale} ${step[0]}: ${words}`);
    }
  } finally { setLocale('en'); }
  assert.equal(buttonOf(['AnswerNamed', {question: 'x', count: 0}]), 'Answer');
  assert.equal(lineOf(['AnswerNamed', {question: 'Notice period', count: 0}]), '1 question: “Notice period”');
  assert.equal(lineOf(['AnswerNamed', {question: 'Expected salary', count: 2}]), '3 questions, first: “Expected salary”');
});

test('LinkedIn signed the person out: renew the sign-in during its 24 h pause, continue after', () => {
  const at = 1_000_000_000, out = extra => ({...held('linkedin_signed_out', extra)});
  assert.equal(nextStep(out({handoffAt: at}), {}, at + 3600e3)[0], 'RenewLinkedin');
  assert.equal(nextStep(out({}), {}, at)[0], 'RenewLinkedin', 'no time known: never a fill LinkedIn would only hand back');
  assert.equal(nextStep(out({handoffAt: at}), {}, at + 25 * 3600e3)[0], 'Continue');
  assert.equal(nextStep(out({handoffAt: at, kept: true}), {}, at + 25 * 3600e3)[0], 'Continue');
});

test('a step done on the form page is no step once that page is closed; a question is still answered in the app', () => {
  for (const reason of ['captcha_runtime', 'sign_in_required', 'incomplete_or_uncertain']) assert.equal(nextStep(held(reason), {closed: true})[0], 'Continue', reason);
  assert.equal(nextStep(held('captcha_runtime', {kept: true}), {closed: true})[0], 'Continue');
  assert.equal(nextStep(held('incomplete_or_uncertain', {missing: ['Notice period']}), {closed: true})[0], 'AnswerNamed');
  assert.equal(nextStep(held('submission_outcome_unknown'), {closed: true})[0], 'ConfirmSent', 'it may already be sent');
});

test('"You stopped it" is said only when the person pressed Stop', () => {
  const line = more => lineOf(nextStep(held('stopped', more)));
  assert.equal(line({kept: true, stopSource: 'user'}), 'You stopped it. Your answers are kept and go back into the form.');
  assert.equal(line({kept: false, stopSource: 'user'}), 'You stopped it. Goes on with your saved answers and CV.');
  assert.equal(line({kept: true}), 'Your answers are kept and go back into the form');
});

test('a form the app closed names its first question too', () => {
  assert.deepEqual(nextStep(held('app_closed', {missing: ['Notice period', 'Salary']})), ['AnswerNamed', {question: 'Notice period', count: 1}]);
});

// Owner, 18 Dec 2026 (via coordinator 27, "Only forward"): a form from Ready to send stays there, and its row says what it waits on; 20 Dec 2026: one button named after that step.
test('a Ready to send row has its own step and button, and none while the app works; one whose page is gone goes on here, never in the person\'s browser', () => {
  const at = (state, extra = {}) => ({id: 'r', kind: 'form', status: 'running', background: {mode: 'fill', state, reason: '', readyToSendAt: 5, ...extra}}), handed = reason => at('needs_user_handoff', {reason});
  const said = (item, facts) => { const step = readyStep(item, facts); return [lineOf(step), buttonOf(step)]; };
  assert.deepEqual(said(at('ready_for_review')), ['Filled. Only Send is left.', 'Send']);
  assert.deepEqual(said(at('ready_for_review'), {sending: true}), ['Sending…', '']);
  assert.deepEqual(said(at('queued', {restored: true})), ['Reopening the saved form…', '']);
  assert.deepEqual(said(handed('app_closed')), ['Goes on with your saved answers and CV', 'Continue']);
  assert.deepEqual(said(handed('submission_outcome_unknown')), ['Send was pressed and no confirmation came. Was it sent?', 'Check submission']);
  // Codex review on #4917: the questions are the form's own state (session-needs.js reviewStates), handed in as `form`.
  assert.deepEqual(said(handed('incomplete_or_uncertain'), {form: {pending: ['Notice period?', 'Visa?']}}), ['2 questions, first: “Notice period?”', 'Answer']);
  assert.deepEqual(said(handed('incomplete_or_uncertain'), {form: {pending: ['Visa?']}}), ['1 question: “Visa?”', 'Answer']);
  assert.deepEqual(said(handed('incomplete_or_uncertain')), ['Finish the fields that are left', 'Finish the form']);
  assert.deepEqual(said(handed('captcha_runtime')), ['Solve the check that you are human', 'Solve the check']);
  assert.equal(readyStep(handed('captcha_runtime'), {closed: true})[0], 'Continue', 'no page left to solve it on: a Needs you row, as for any other form');
  assert.equal(readyStep({id: 's', kind: 'form', status: 'done', background: {state: 'needs_user_handoff', reason: 'filled_on_server'}})[0], 'ReviewSend', 'a form our server filled');
});

test('a file chosen by hand that may not be in the form is the step in both lists, by its name; a pressed Submit, a closed form and a check come first', () => {
  const file = {fileLeft: 'my-best-cv.pdf'}, said = step => [lineOf(step), buttonOf(step)], words = ['Check that your file is attached: my-best-cv.pdf', 'Finish the form'];
  assert.deepEqual(said(nextStep(held('incomplete_or_uncertain', file), {left: 2})), words);
  assert.equal(sectionOf('CheckFile'), 'one');
  const ready = {id: 'r', kind: 'form', status: 'running', background: {mode: 'fill', state: 'ready_for_review', reason: '', readyToSendAt: 5, ...file}};
  assert.deepEqual(said(readyStep(ready)), words, 'before Send');
  assert.equal(readyStep(ready, {sending: true})[0], 'Sending');
  assert.deepEqual(said(readyStep({...ready, background: {...ready.background, fileLeft: true}})), ['Check that your file is attached', 'Finish the form'], 'a list that cannot be read has no name to say');
  assert.equal(stepOf(held('submission_outcome_unknown', file)), 'ConfirmSent');
  assert.equal(stepOf(held('captcha_runtime', file)), 'SolveCheck');
  assert.equal(stepOf(held('app_closed', {...file, kept: true})), 'Continue');
  assert.equal(stepOf(held('incomplete_or_uncertain', {...file, kept: true}), {closed: true}), 'Continue', 'its page is gone: nothing to check it on');
});

test('a checked job with nothing named says Apply, with words for every reason the extension gives (triage-verdict.js), never its raw id', () => {
  const read = why => ({eligible: true, captcha: false, login: false, accountCreation: false, simple: false, why, questions: []});   // words-ok: our own read's fields
  for (const why of ['unknown', 'posting', 'frame', 'check']) {
    assert.equal(jobStep(read(why))[0], 'Apply', why);
    assert.match(chipOf(read(why)).detail, / /, `${why}: words, not an id`);
    assert.notEqual(chipOf(read(why)).detail, why);
  }
});

// Why (owner, 21 Dec 2026, on the picture: "Yes, as shown (Recommended)"): the row said Solve the check or Sign in, and its press opened the job's details, where there was nothing to solve or sign in to.
test('a checked job that asks for a check or a sign-in says Apply too: nothing of it is open yet', () => {
  const read = more => ({eligible: true, captcha: false, login: false, accountCreation: false, simple: false, why: 'unknown', questions: [], ...more});   // words-ok: our own read's fields
  const said = step => [buttonOf(step), lineOf(step), sectionOf(step[0])];
  assert.deepEqual(said(jobStep(read({captcha: true}))), ['Apply', 'Not started yet. This site asks for a check', 'start']);   // words-ok: our own read's fields
  assert.deepEqual([said(jobStep(read({login: true}))), said(jobStep(read({accountCreation: true})))], [['Apply', 'Not started yet. This site asks you to sign in', 'start'], ['Apply', 'Not started yet. This site asks you to sign in', 'start']]);
});

// Why (A61, seen live 21 Dec 2026): a checked job's row named "Data Consent" with an Answer button, and the app has no place to answer a consent; with only that left the step is Apply (owner, 21 Dec 2026), since nothing is open yet.
test('a checked job names and counts only the questions the app can take; with only a consent left its step is Apply', () => {
  const NOTICE = 'What is your notice period?', CONSENT = 'Data Consent', ESSAY = 'Pick your office for this role';
  const judged = {[keyOf(NOTICE)]: {reuse: 'reusable', covered_by: ''}, [keyOf(CONSENT)]: {reuse: 'consent', covered_by: ''}, [keyOf(ESSAY)]: {reuse: 'one_job', covered_by: ''}};
  const read = labels => ({eligible: true, captcha: false, login: false, accountCreation: false, simple: true, questions: labels, match: consentMatch(missingOf(labels, judged, [], () => '', new Set(), labels.map((_, at) => at)), {})});   // the stored consent fact, seen through the settings   // words-ok: our own read's fields
  assert.equal(read([CONSENT, NOTICE]).match.missing.length, 2, 'the check still knows both');
  assert.deepEqual(jobStep(read([CONSENT, ESSAY, NOTICE])), ['AnswerNamed', {question: NOTICE, count: 0}], 'mixed');
  assert.deepEqual(jobStep(read([CONSENT])), ['Apply', {}], 'only form-only ones left');
  assert.deepEqual([lineOf(jobStep(read([CONSENT, ESSAY]))), buttonOf(jobStep(read([CONSENT, ESSAY])))], ['Not started yet', 'Apply']);
  assert.equal(needSections([{item: {}, step: jobStep(read([ESSAY])), fit: 1}])[0].name, 'start');
});

// Owner, 21 Dec 2026, asked via AskUserQuestion with the pictures: "Yes, ship it (Recommended)": "Finish the form" for a whole form everywhere, "Answer" only where the drawer can answer.
test('a row whose questions only the form can take (several answers, a file) says Finish the form, as its drawer does; one the drawer can answer keeps Answer', () => {
  const asks = [{key: 'l', label: 'Languages you speak', type: 'checkbox-group', options: ['English', 'French'], multiple: true}, {key: 'p', label: 'Portfolio (PDF)', type: 'file', options: [], multiple: false}];
  const background = {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1, pending: asks.map(ask => ask.label), asks};
  const pageOnly = nextStep({id: 'f', kind: 'form', status: 'input', background});
  assert.deepEqual([pageOnly[0], buttonOf(pageOnly)], ['FinishForm', 'Finish the form']);
  const mixed = nextStep({id: 'm', kind: 'form', status: 'input', background: {...background, pending: ['Notice period', ...background.pending]}});
  // Why-changed: the count left out what only the page takes, so the row said 2 where its drawer listed 3 (A105) — coordinator 27, 22 Dec 2026: the row says the drawer's own number, and names the first one answered in the app.
  assert.deepEqual([mixed[0], mixed[1].question, mixed[1].count + 1, buttonOf(mixed)], ['AnswerNamed', 'Notice period', 3, 'Answer'], 'named: the first the drawer answers; counted: all it lists');
  for (const step of ['CheckFile', 'CheckFileAny', 'CheckFiles']) assert.equal(buttonOf([step, {}]), buttonOf(['FinishForm', {}]), `${step}: one word for the whole form`);
});

// Why (owner, 21 Dec 2026, asked via AskUserQuestion with the picture: "Yes, as shown (Recommended)"): a Background form with a finished AI answer waits in Ready to send, and its row names that answer; its button says Send (owner, the same day).
test('a Ready to send row names the answer the AI wrote until it is read, and its button stays Send', () => {
  const item = {id: 'd', background: {mode: 'fill', state: 'ready_for_review', readyToSendAt: 1}}, form = (...drafts) => ({form: {drafts}});
  const why = {label: 'Why do you want to work here? *', outline: false}, story = {label: 'Tell us about a project', outline: false};
  const row = facts => { const step = readyStep(item, facts); return [lineOf(step), buttonOf(step)]; };
  assert.deepEqual(row(form(why)), ['Read this first: “Why do you want to work here?”', 'Send']);
  assert.deepEqual(row(form(why, story)), ['Read these 2 first: “Why do you want to work here?”', 'Send']);
  assert.deepEqual(row(form()), ['Filled. Only Send is left.', 'Send'], 'read (edited or kept): nothing to name');
  assert.equal(readyStep(item, {...form(why), sending: true})[0], 'Sending', 'their Submit is already pressed');
  assert.equal(readyStep({...item, background: {...item.background, held: ['file_not_in']}}, form(why))[0], 'CheckFiles', 'a file that is not in comes first');
  assert.equal(nextStep({id: 'n', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain'}}, {form: {drafts: [{...why, outline: true}], pending: [why.label]}})[0], 'AnswerNamed', 'an outline still waits in Needs you');
  try {
    for (const locale of SUPPORTED_LOCALES) {
      setLocale(locale);
      for (const words of [...row(form(why)), ...row(form(why, story)), t('pagesNextStep.readDraftTitle', {count: 1}), t('pagesNextStep.readDraftTitle', {count: 3})]) assert.ok(words && !/pagesNextStep|[{}]/.test(words), `${locale}: ${words}`);
    }
  } finally { setLocale('en'); }
});

// Why (21 Dec 2026, seen live): two applications the app could not start said "Filling" for good. What the row says instead, and its one button.
test('a run that never left the queue goes on from what was kept; one that cannot be read can only be cancelled', () => {
  const row = background => nextStep({id: 's', kind: 'form', background: {state: 'needs_user_handoff', mode: 'fill', ...background}}, {left: 2});
  assert.deepEqual([row({reason: 'not_started', kept: true})[0], row({reason: 'not_started'})[0]], ['Continue', 'Continue'], 'never "Finish the form": no page is open');
  const step = row({reason: 'run_unreadable', kept: true});
  assert.deepEqual([step[0], buttonOf(step), lineOf(step), sectionOf(step[0])], ['CancelRun', 'Cancel application', 'It stopped before the form was done', 'restart']);
});

test('a Send whose form is still open says what it still asks, and one that is not known asks was it sent (A63/A65)', () => {
  const pressed = extra => ({id: 'p', kind: 'form', status: 'running', background: {mode: 'full', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', manualOverride: true, ...extra}});
  const said = (item, facts) => { const step = nextStep(item, facts); return [step[0], lineOf(step), buttonOf(step)]; };
  assert.deepEqual(said(pressed({afterPress: 'form'}), {form: {pending: ['Notice period?']}}), ['StillAsks', 'The site still asks: “Notice period?”', 'Answer']);
  assert.deepEqual(said(pressed({afterPress: 'form'}), {form: {pending: ['Notice period?', 'Visa?']}}), ['StillAsks', 'The site still asks 2 questions, the first: “Notice period?”', 'Answer']);
  assert.deepEqual(said(pressed({afterPress: 'form'})), ['FormStillOpen', 'Send was pressed, but the site kept the form open', 'Look at the form']);
  assert.equal(sectionOf('StillAsks'), 'answer', 'under Answer questions, not Check or restart');
  for (const extra of [{}, {afterPress: ''}, {afterPress: 'other'}, {afterPress: 'moved'}]) assert.equal(nextStep(pressed(extra))[0], 'ConfirmSent', 'unknown or any other word: the person is asked');
  assert.notEqual(nextStep(pressed({afterPress: 'form'}), {closed: true})[0], 'Continue', 'a closed page never turns a pressed Send into a fill again');
  assert.equal(nextStep(pressed({afterPress: 'form', reason: 'stopped'}))[0], 'Continue', 'only an unknown outcome carries the word');
});

test('a refused application says the site did not accept it, under Check or restart, never "was it sent?" (A88)', () => {
  const item = afterPress => ({id: 'p', kind: 'form', status: 'running', background: {mode: 'full', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', manualOverride: true, afterPress}});
  for (const word of ['refused', 'spam']) {
    const step = nextStep(item(word));
    assert.deepEqual([step[0], lineOf(step), buttonOf(step)], ['Refused', 'The site did not accept this application', 'Look at the form']);
  }
  assert.equal(sectionOf('Refused'), 'restart');   // nothing to answer in the app (owner's pictures, 21 Dec 2026, via coordinator 27)
});

test('A105: the row counts every question its drawer lists, one only the page can take included, and names the first the app can take', () => {
  const form = {pending: ['Certificate', 'Notice period', 'Salary'], asks: [{key: 'c', label: 'Certificate', type: 'file', options: []}]};
  for (const reason of ['incomplete_or_uncertain', 'app_closed']) {
    const step = nextStep(held(reason), {left: 3, form});
    assert.deepEqual(step, ['AnswerNamed', {question: 'Notice period', count: askedItems(form).length - 1}], reason);
    assert.match(lineOf(step), /^3 questions/, reason);
  }
});

// Owner, 22 Dec 2026, asked with choices: "Say why, wait for you". After a restart the row said only that the answers are kept.
test('A136: a form that waited at the site\'s check, its page gone, says the site asked for a check and offers Continue', () => {
  for (const kept of [true, false]) {
    const step = nextStep(held('captcha_runtime', {kept}), {closed: true});
    assert.deepEqual([lineOf(step), buttonOf(step)], ['The site asked for a check. Continue opens it again.', 'Continue']);
  }
  assert.equal(lineOf(nextStep(held('sign_in_required', {kept: true}), {closed: true})), 'Your answers are kept and go back into the form', 'another reason keeps its own words');
});

// Owner, 22 Dec 2026, asked with choices: "Answer, then Continue", the same in the row and the drawer.
test('A140: a closed form says Answer while a question is open, then Continue once each is answered in the drawer', () => {
  const file = {key: 'p', label: 'Portfolio (PDF)', type: 'file', options: [], multiple: false}, closed = held('app_closed', {kept: true, pending: ['Notice period', 'Salary', file.label], asks: [file]});
  const said = drafts => { const step = nextStep(closed, {drafts}); return [buttonOf(step), step[1].question]; };
  assert.deepEqual(said({}), ['Answer', 'Notice period']);
  assert.deepEqual(said({'Notice period': '1 month'}), ['Answer', 'Salary'], 'the one still open is named');
  assert.deepEqual(said({'Notice period': '1 month', Salary: '  '}), ['Answer', 'Salary'], 'a blank is no answer');
  assert.deepEqual(said({'Notice period': '1 month', Salary: '90000'}), ['Continue', undefined], 'the file is taken on the page, once it is open again');
  assert.equal(buttonOf(nextStep(held('app_closed', {kept: true, pending: [file.label], asks: [file]}))), 'Continue', 'nothing the closed drawer can take');
  assert.equal(buttonOf(nextStep(held('incomplete_or_uncertain', {pending: ['Notice period']}), {drafts: {'Notice period': 'x'}})), 'Answer', 'an open page takes the answer itself: typed is not yet in it');
});

test('A231: the row names a long question whole, or cut at a word with "…", never mid-word', () => {
  const whole = `I hereby certify that the answers given in this application are true and complete to the best of my knowledge. ${'I authorise the employer to verify them. '.repeat(3)}`.trim();
  const key = whole.slice(0, 120), item = held('incomplete_or_uncertain');
  const named = nextStep(item, {left: 1, form: {pending: [key], full: {[key]: whole}}});
  assert.equal(named[1].question, whole);
  const unknown = nextStep(item, {left: 1, form: {pending: [key]}});
  assert.match(unknown[1].question, /\s?\S+…$/);
  assert.ok(whole.startsWith(`${unknown[1].question.slice(0, -1)} `), 'the cut ends at a word');
});
