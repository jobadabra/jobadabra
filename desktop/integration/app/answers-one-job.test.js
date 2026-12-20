// Guard: privacy — one job's answers, page and sign-in cookies never reach another employer's form: two jobs that share a form address, through the real extension server (layer 3).
// Why (#4905, 19 Dec 2026): "Open in my browser" kept a form by site and path only, so the second job's tab was given the first job's cover letter, page and cookies. Made-up jobs and letters.
// Job: serve stored answers
import assert from 'node:assert/strict';
import {after, before, beforeEach, test} from 'node:test';
import {startSessionKit} from './session-kit.js';

const FORM = 'https://forms.example.test/apply', A = 'https://one.example.test/jobs/1', B = 'https://two.example.test/jobs/2';
const LETTER = [{field: 'letter', label: 'Cover letter', type: 'textarea', required: true}];
const tab = (page, session) => `${page}#jobpilotto-fill=${session}`;
const handed = (url, letter, sid) => ({url, storage: {cookies: [{name: 'sid', value: sid, domain: 'forms.example.test', path: '/', secure: true}], origins: []},
  snapshot: {fields: [{id: 'letter', type: 'textarea', label: 'Cover letter', value: letter}], files: []},
  night: {role: 'form', answers: [{field: 'letter', label: 'Cover letter', answer: {field: 'letter', value: letter, use: 'fill'}}]}});
let kit, handoffs, kept;
before(async () => {
  kit = await startSessionKit();
  handoffs = await import('../../lib/ready-handoff.js');
  kept = (await import('../../lib/kept-forms.js')).keptFormsFor(kit.storage);
  kit.server.setVisitRoute('/extension/ready-handoff', (await import('../../lib/ready-handlers.js')).handoffRoute);   // the route alone: no night site, no auto-send
});
beforeEach(() => {
  handoffs.clear(); kit.terminals._reset();
  for (const id of ['sa', 'sb']) kept.forget(id);
});
after(async () => { handoffs?.clear(); await kit?.close(); });

const start = (id, url) => kit.terminals.startForm({id, url, title: `Role ${id}`, company: `Company ${id}`});
/** The letter the app serves the tab at `url` from what it kept, or null: the kit has no AI set up, so a question that nothing kept answers comes back as 503. */
const letterFor = async url => {
  try { return (await kit.call('/extension/answer', {url, fields: LETTER})).answers?.[0]?.value ?? null; }
  catch (error) { if (/\/extension\/answer answered 503/.test(error.message)) return null; throw error; }
};
/** The page and cookies the app hands the tab at `url`, or null. */
const pageFor = async url => (await kit.call('/extension/ready-handoff', {url})).handoff;

test('two jobs handed over on one shared form: each tab gets its own letter, page and cookies', async () => {
  start('sa', A); start('sb', B);
  handoffs.keepForJob(handed(`${FORM}?step=1`, 'Letter A', 'cookie-a'), A);
  handoffs.keepForJob(handed(`${FORM}?step=1`, 'Letter B', 'cookie-b'), B);
  for (const [session, letter, cookie] of [['sa', 'Letter A', 'cookie-a'], ['sb', 'Letter B', 'cookie-b']]) {
    assert.deepEqual((await pageFor(tab(`${FORM}?step=1`, session)))?.cookies.map(each => each.value), [cookie], session);
    assert.equal(await letterFor(tab(`${FORM}?step=1`, session)), letter, session);
  }
});

test('only job A was handed over: no other tab on the same form gets its letter, page, cookies or page kind, and A still gets all of its own', async () => {
  start('sa', A); start('sb', B);
  handoffs.keepForJob(handed(FORM, 'Letter A', 'cookie-a'), A);
  for (const url of [tab(FORM, 'sb'), FORM, tab(FORM, 'unknown')]) {   // B's own tab, a tab with no session, a session the app does not know
    assert.equal(await letterFor(url), null, `letter: ${url}`);
    assert.equal(await pageFor(url), null, `page and cookies: ${url}`);
    await kit.call('/extension/page-kind', {url, title: 'Role', forget: true});
  }
  assert.equal((await pageFor(tab(A, 'sa')))?.url, FORM, 'A: sent to its own page');
  assert.equal(await letterFor(tab(FORM, 'sa')), 'Letter A');
  assert.equal((await kit.call('/extension/page-kind', {url: tab(FORM, 'sa'), title: 'Role'})).by, 'night', 'another tab could not drop A\'s page kind');
});

test('two jobs whose links differ only in the query are two jobs', async () => {
  start('sa', `${FORM}?job=1`); start('sb', `${FORM}?job=2`);
  handoffs.keepForJob(handed(`${FORM}?job=1`, 'Letter A', 'cookie-a'), `${FORM}?job=1`);
  assert.equal(await pageFor(tab(`${FORM}?job=2`, 'sb')), null);
  assert.equal(await letterFor(tab(`${FORM}?job=2`, 'sb')), null);
  assert.equal(await letterFor(tab(`${FORM}?job=1`, 'sa')), 'Letter A');
});

// Why (20 Dec 2026): a board that lists jobs without links gives them one page address, told apart only after "#" (src/job_identity.py); Apply cut that part, so both shared one session.
test('two jobs of one board page, told apart only after "#": Apply starts two sessions and each tab gets its own letter, page and cookies', async () => {
  const board = 'https://board.example.test/jobs', nurse = `${board}#job:acme--nurse--madrid`, cook = `${board}#job:acme--cook--madrid`;
  for (const [id, url] of [['sa', nurse], ['sb', cook]]) assert.equal((await kit.applyOne(url, {company: 'Acme'}, id)).session.id, id);
  handoffs.keepForJob(handed(FORM, 'Letter A', 'cookie-a'), nurse);
  assert.deepEqual([await letterFor(tab(FORM, 'sb')), await pageFor(tab(board, 'sb'))], [null, null], 'the cook gets nothing of the nurse');
  assert.equal((await pageFor(tab(board, 'sa')))?.cookies[0].value, 'cookie-a');
  assert.equal(await letterFor(tab(FORM, 'sa')), 'Letter A');
  kept.save('sa', nurse, handed(FORM, 'Letter A', 'cookie-a')); handoffs.clear();
  assert.deepEqual([await letterFor(tab(FORM, 'sa')), await letterFor(tab(FORM, 'sb')), kept.keptAnswers(cook)], ['Letter A', null, null]);
  assert.equal(kept.keptAnswers(board), null, 'the bare page names no job');
});

// A form kept before 20 Dec 2026 under the bare page: its own session still finds it, a new session of either job does not (it may hold both jobs' answers).
test('a form kept under the old bare address is its own session\'s only', async () => {
  const board = 'https://board.example.test/jobs';
  start('sa', board); kept.save('sa', board, handed(FORM, 'Letter A', 'cookie-a'));
  start('sb', `${board}#job:acme--cook--madrid`);
  assert.deepEqual([await letterFor(tab(FORM, 'sa')), await letterFor(tab(FORM, 'sb')), kept.keptAnswers(`${board}#job:acme--nurse--madrid`)], ['Letter A', null, null]);
});

test('forms kept on disk: each session gets its own letter on the shared form; a tab with no session gets none, also when A\'s own posting is that form', async () => {
  start('sa', FORM); start('sb', B);
  kept.save('sa', FORM, handed(FORM, 'Letter A', 'cookie-a')); kept.save('sb', B, handed(FORM, 'Letter B', 'cookie-b'));
  assert.deepEqual([await letterFor(tab(FORM, 'sa')), await letterFor(tab(FORM, 'sb')), await letterFor(FORM)], ['Letter A', 'Letter B', null]);
  kept.forget('sb');
  assert.equal(await letterFor(tab(FORM, 'sb')), null, 'B kept nothing: not A\'s');
  assert.equal(kept.keptAnswers(B), null, '"Fill it again" on B finds only B\'s');
});

// The person's own edit is never checked again (app-core/src/kept-recheck.js, 20 Dec 2026, #4991: what they answered themselves is never asked), so the check comes before the edit here.
test('an edit by hand and a checked value go to the session\'s own form only', () => {
  kept.save('sa', A, handed(FORM, 'Letter A', 'cookie-a')); kept.save('sb', B, handed(FORM, 'Letter B', 'cookie-b'));
  const letters = () => ['sa', 'sb'].map(id => kept.read(id).answers[0].answer.value);
  const verdict = [{key: kept.answersFor(tab(FORM, 'sb'), LETTER, B).answers[0].recheck, answer: {field: 'letter', value: 'Letter B, checked', use: 'fill'}}];
  assert.equal(kept.markChecked(tab(FORM, 'sb'), verdict, A), 0);
  assert.equal(kept.markChecked(tab(FORM, 'sb'), verdict, B), 1);
  assert.deepEqual(letters(), ['Letter A', 'Letter B, checked']);
  assert.equal(kept.saveEdit('sa', handed(tab(FORM, 'sb'), 'Letter B, edited', 'x'), kept.savedAt('sa')), null, 'B\'s tab read into A\'s form');
  assert.ok(kept.saveEdit('sb', handed(tab(FORM, 'sb'), 'Letter B, edited', 'x'), kept.savedAt('sb')));
  assert.deepEqual(letters(), ['Letter A', 'Letter B, edited']);
  assert.equal(kept.answersFor(tab(FORM, 'sb'), LETTER, B).answers[0].recheck, undefined, 'their own edit is asked of no AI');
});
