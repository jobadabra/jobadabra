// Fill it again (lib/fill-again.js): a background application whose form page is gone is filled again in its own mode; the refill itself presses nothing.
// Why (owner, 18 Dec 2026: "Too many times the tab/session is getting lost … there is no way to restore in the exact state"; asked via AskUserQuestion: "Save + Restore (Recommended)";
// 19 Dec 2026, via coordinator 27, "Yes, as written": "Fill it again keeps the job's mode unless its max is background").
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fillAgain, refillMode} from '../../../lib/fill-again.js';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const url = 'https://jobs.example.test/analyst';
const NOW = Date.parse('2026-12-18T10:00:00Z');
const item = (background = {state: 'needs_user_handoff', reason: 'app_closed'}) => ({id: 'old', url, title: 'Analyst', company: 'Example Co', location: 'Geneva', workMode: 'Hybrid', background});
const fake = calls => ({
  stopOne: async id => { calls.push(['stop', id]); return {ok: true}; },
  enqueue: async (jobs, mode, batch, eligibility) => { calls.push(['enqueue', jobs, mode, batch, eligibility]); return {ok: true, sessions: ['s2']}; },
});

// The real store and controller (as apply-again-in-chrome.test.js builds them); Settings itself is a confirmed Full automation, the worst case.
function world(stored, {pages = []} = {}) {
  const app = {id: 'app', url, stage: 'Kit ready'}, sections = new Map([['Background Apply', JSON.stringify({version: 1, session: 'old', owner: 'o1', manualOverride: true, ...stored})]]);
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return [];
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const records = new Map([['old', {...item({mode: stored.mode, state: stored.state, reason: stored.reason, manualOverride: true}), kind: 'form', outcome: '', startedAt: '2026-12-17T10:00:00Z'}]]);
  const terminals = {list: () => [...records.values()], byUrl: u => [...records.values()].filter(r => r.url === u && !r.outcome).pop() || null, record: id => records.get(id) || null, report: () => {}, remove: id => records.delete(id),
    startForm: given => (records.set(given.id, {...given, kind: 'form', outcome: ''}), records.get(given.id))};
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW, uuid: () => 'attempt'});
  const controller = createBackgroundApplyController({}, {store, uuid: () => 'new1-xyz', terminals, started: NOW - 1000, stop: () => false, port: 1, token: () => 'fictional', notify: () => {}, log: () => {},
    config: () => ({mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1'}), browser: {ready: () => true, start: async () => ({owner: 'o1'}), closeSession: async () => true, wake: () => {}, sessionsWithPage: async () => new Set(pages)},
    reader: {busy: () => false, take: () => null, takeEnded: () => []}});
  return {store, controller, sections, records};
}

// Owner, 19 Dec 2026, via coordinator 27 ("Yes, as written"): "Fill it again keeps the job's mode unless its max is background". The item's own stamp, never Settings'.
test('a Full automation job filled again keeps Full automation with its own confirmation stamp, not the one saved in Settings', async () => {
  const w = world({mode: 'auto', chosenAt: 'c-item', autoConfirmedAt: 'a-item', linkedinConfirmedAt: 'l-item', state: 'needs_user_handoff', reason: 'app_closed'});
  const result = await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)});
  assert.equal(result.ok, true, result.error);
  assert.equal(result.capped, '');
  const queued = JSON.parse(w.sections.get('Background Apply'));
  assert.deepEqual([queued.mode, queued.state, queued.chosenAt, queued.autoConfirmedAt, queued.linkedinConfirmedAt], ['auto', 'queued', 'c-item', 'a-item', 'l-item']);
});

// Guard: safety — a refill never sends without the item's own Full automation stamp: with none it is filled in Background and the Submit gate refuses an automatic press.
test('a Full automation item with no confirmation stamp is filled again in Background, and the Submit gate refuses its press', async () => {
  const w = world({mode: 'auto', chosenAt: 'c1', state: 'needs_user_handoff', reason: 'app_closed'});
  const result = await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)});
  assert.equal(result.ok, true, result.error);
  assert.equal(result.capped, 'unconfirmed');
  const queued = JSON.parse(w.sections.get('Background Apply'));
  assert.deepEqual([queued.mode, queued.autoConfirmedAt || ''], ['fill', '']);
  assert.equal((await w.store.claim(url, queued.session, 'o1')).ok, true);
  const proof = {answer: 'ready', step: 'final', requiredComplete: true, safe: true, submitControl: 'Send', signature: 'sig'};
  assert.equal((await w.store.ready(url, queued.session, 'o1', proof)).state, 'ready_for_review', 'no countdown');
  const press = await w.store.reserve(url, queued.session, 'o1', proof, {mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1'});
  assert.equal(press.submit, false, 'Settings\' stamp never stands in for the item\'s');
});

test('a Full automation job whose form asked a captcha or a bot check is capped at Background; other modes stay as they were', () => {
  for (const reason of ['captcha_runtime', 'captcha_preflight', 'bot_check_unknown']) assert.deepEqual(refillMode({mode: 'auto', autoConfirmedAt: 'a1', reason}), {mode: 'fill', capped: 'captcha'}, reason);
  assert.deepEqual(refillMode({mode: 'auto', autoConfirmedAt: 'a1', reason: 'stopped'}), {mode: 'auto', capped: ''});
  assert.deepEqual(refillMode({mode: 'fill', reason: 'stopped'}), {mode: 'fill', capped: ''});
});

test('the old run is handed over first, then the job is queued once, with its own choice stamp and eligibility', async () => {
  const calls = [];
  const result = await fillAgain(item(), {controller: fake(calls), read: async () => ({mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1', allowIneligible: true, state: 'needs_user_handoff', reason: 'app_closed'})});
  assert.deepEqual(result, {ok: true, how: 'fresh', sessions: ['s2'], mode: 'auto', capped: ''});
  assert.deepEqual(calls, [['stop', 'old'], ['enqueue', [{url, title: 'Analyst', company: 'Example Co', location: 'Geneva', workMode: 'Hybrid'}], 'auto', {chosenAt: 'c1', autoConfirmedAt: 'a1', linkedinConfirmedAt: ''}, {allowIneligible: true}]]);
});

test('a pressed Submit with no confirmation, a gone session or an unreadable run changes nothing', async () => {
  for (const [given, stored, words] of [
    [item({state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}), {mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}, /already pressed/],   // the store says so, not only the card (continue-quick.test.js)
    [item(), {mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}, /already pressed/],
    [null, {mode: 'fill'}, /no longer in the list/],
    [item(), null, /could not be read/],
  ]) {
    const calls = [];
    const result = await fillAgain(given, {controller: fake(calls), read: async () => stored});
    assert.equal(result.ok, false);
    assert.match(result.error, words);
    assert.deepEqual(calls, [], 'nothing stopped, nothing queued');
  }
});

// Coordinator 27, 18 Dec 2026 (live, a form the check handed to the person with one question left): "Fill it again" said nothing and started nothing, because the held hand-off still
// answered the store's queue as the live run (stopOne skips a run already handed over). It is ended first ('stopped'), so it could go on; since 21 Dec 2026 it goes on under its own id; still nothing is pressed.
test('a form handed to the person before the press goes on under its own id', async () => {
  const w = world({mode: 'fill', chosenAt: 'c1', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain'});
  const result = await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)});
  assert.equal(result.ok, true, result.error);
  const queued = JSON.parse(w.sections.get('Background Apply'));
  assert.deepEqual([queued.state, queued.mode, queued.session], ['queued', 'fill', 'old'], 'the same run, queued to fill');
});

test('a run that cannot be started shows its reason', async () => {
  const calls = [], controller = {...fake(calls), enqueue: async () => ({ok: false, error: 'Confirm this Apply mode in Settings first.'})};
  const result = await fillAgain(item(), {controller, read: async () => ({mode: 'fill', chosenAt: 'c1', state: 'needs_user_handoff', reason: 'app_closed'})});
  assert.deepEqual(result, {ok: false, error: 'Confirm this Apply mode in Settings first.'});
});

// Why-changed: a form with a question open kept its Ready stamp when filled again (18 Dec 2026) — owner, 21 Dec 2026, live: "IN ready to send should be only the button "Send"... No further action from the user."
test('filled again, a form keeps its Ready stamp only while nothing was left for the person; one never in Ready gets none', async () => {
  for (const [reason, stamp] of [['app_closed', NOW - 5000], ['incomplete_or_uncertain', 0]]) {
    const w = world({mode: 'fill', chosenAt: 'c1', state: 'needs_user_handoff', reason, readyToSendAt: NOW - 5000});
    assert.equal((await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)})).ok, true);
    const queued = JSON.parse(w.sections.get('Background Apply'));
    assert.deepEqual([queued.state, queued.readyToSendAt], ['queued', stamp], reason);
  }
  const plain = world({mode: 'fill', chosenAt: 'c1', state: 'needs_user_handoff', reason: 'app_closed'});
  assert.equal((await fillAgain(plain.records.get('old'), {controller: plain.controller, read: next => plain.store.read(next)})).ok, true);
  assert.equal(JSON.parse(plain.sections.get('Background Apply')).readyToSendAt, undefined);
});

// Why (owner's live test on 0.9.72, via coordinator 27, 19 Dec 2026): a closed form held for another reason than a question left answered "This job already has an application session", its own.
for (const reason of ['browser_session_unavailable', 'needs_user']) {
  test(`a closed form held for ${reason}, with nothing pressed, goes on under its own id`, async () => {
    const w = world({mode: 'fill', chosenAt: 'c1', state: 'needs_user_handoff', reason});
    const result = await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)});
    assert.equal(result.ok, true, result.error);
    const queued = JSON.parse(w.sections.get('Background Apply'));
    assert.deepEqual([queued.state, queued.mode, queued.session], ['queued', 'fill', 'old']);
  });
}

// Guard: safety — Fill it again must never clear a hand-off only the person can settle: a press with no confirmation, a bot check, a form in their own browser or window, a reserved press.
for (const [reason, extra] of [['submission_outcome_unknown', {}], ['opened_in_browser', {}], ['opened_in_window', {}], ['needs_user', {attempt: 'a1'}]]) {
  test(`Fill it again leaves a hand-off for ${reason}${extra.attempt ? ' with a reserved press' : ''} exactly as it was`, async () => {
    const w = world({mode: 'fill', chosenAt: 'c1', state: 'needs_user_handoff', reason, ...extra});
    const before = w.sections.get('Background Apply');
    const result = await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)});
    assert.equal(result.ok, false);
    const after = JSON.parse(w.sections.get('Background Apply')), was = JSON.parse(before);
    assert.deepEqual([after.session, after.reason, after.state, after.manualOverride], [was.session, was.reason, was.state, true]);
  });
}

// The owner's real case (0.9.72, via coordinator 27): two forms held for a captcha on 18 Dec (state manual_submit_required), their pages gone after a restart.
for (const mode of ['fill', 'auto']) {
  test(`a ${mode} form held for a captcha whose page is gone is filled again in Background, to stop at the check for the person`, async () => {
    const w = world({mode, chosenAt: 'c1', ...(mode === 'auto' ? {autoConfirmedAt: 'a1'} : {}), state: 'manual_submit_required', reason: 'captcha_runtime'}, {pages: []});
    const result = await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)});
    assert.equal(result.ok, true, result.error);
    assert.equal(result.capped, mode === 'auto' ? 'captcha' : '');
    const queued = JSON.parse(w.sections.get('Background Apply'));
    assert.deepEqual([queued.state, queued.mode, queued.autoConfirmedAt || ''], ['queued', 'fill', '']);
  });
}

// Guard: safety — a captcha or bot check whose page is still open stays the person's to solve there; Fill it again changes nothing.
for (const reason of ['captcha_runtime', 'bot_check_unknown']) {
  test(`Fill it again leaves a ${reason} hand-off whose page is still open exactly as it was`, async () => {
    const state = reason === 'captcha_runtime' ? 'manual_submit_required' : 'needs_user_handoff';
    const w = world({mode: 'fill', chosenAt: 'c1', state, reason}, {pages: ['old']});
    const was = JSON.parse(w.sections.get('Background Apply'));
    const result = await fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)});
    assert.equal(result.ok, false);
    // What to do, never only "already has an application session" (the owner's dead end).
    assert.match(result.error, reason === 'captcha_runtime' ? /same form is open for you\. Solve the check/ : /already needs you in Sessions: finish it there/);
    const after = JSON.parse(w.sections.get('Background Apply'));
    assert.deepEqual([after.session, after.reason, after.state, after.manualOverride], [was.session, was.reason, was.state, true]);
  });
}

// Guard: safety — a sent run its site stopped is asked about, never filled again on a press of Continue (A288, 24 Dec 2026: that press was refused with "The same form is open for you" on a page that was gone).
test('Continue on a sent run whose page is gone asks "Was it sent?"; with the page still open, or a browser that does not answer, nothing changes', async () => {
  const stored = {mode: 'fill', chosenAt: 'c1', state: 'manual_submit_required', reason: 'captcha_runtime', attempt: 'a1', submittedAt: NOW - 60000}, press = w => fillAgain(w.records.get('old'), {controller: w.controller, read: next => w.store.read(next)});
  const gone = world(stored), answer = await press(gone);
  assert.deepEqual([answer.ok, answer.code], [false, 'sent-unsure']);
  const after = JSON.parse(gone.sections.get('Background Apply'));
  assert.deepEqual([after.session, after.reason, after.state, after.attempt], ['old', 'submission_outcome_unknown', 'needs_user_handoff', 'a1']);
  assert.equal(gone.records.get('old').background.reason, 'submission_outcome_unknown', 'the drawer asks at once');
  const open = world(stored, {pages: ['old']});
  assert.equal((await press(open)).ok, false);
  assert.equal(JSON.parse(open.sections.get('Background Apply')).reason, 'captcha_runtime', 'the page is still there to finish it on');
  const silent = world(stored);
  silent.controller.heldParts.browser = () => ({sessionsWithPage: async () => { throw new Error('busy'); }});
  await press(silent);
  assert.equal(JSON.parse(silent.sections.get('Background Apply')).reason, 'captcha_runtime');
});

// Owner, 19 Dec 2026: "A job runs at the lower of the batch's pick and its own max" (#4966): a refill of a job kept at Background never goes on in Full automation, and says so.
test('a Full automation job kept at Background is filled again in Background: a held reason that does not say why is "limit", a captcha says captcha', () => {
  const auto = {mode: 'auto', autoConfirmedAt: 'a1'};
  assert.deepEqual(refillMode({...auto, reason: 'stopped', maxAutomation: 'background'}), {mode: 'fill', capped: 'limit'});
  assert.deepEqual(refillMode({...auto, reason: 'sign_in_required'}), {mode: 'fill', capped: 'limit'});
  assert.deepEqual(refillMode({...auto, reason: 'captcha_runtime', maxAutomation: 'background'}), {mode: 'fill', capped: 'captcha'});
});
test('a limit only the store knows still reaches the person: the run it saved says the mode', async () => {
  const kept = {mode: 'auto', chosenAt: 'c1', autoConfirmedAt: 'a1', state: 'needs_user_handoff', reason: 'stopped'}, reads = [kept, {mode: 'fill'}];
  const controller = {stopOne: async () => null, endHandoff: async () => null, enqueue: async () => ({ok: true, sessions: ['next']})};
  const result = await fillAgain({id: 'old', url: 'https://jobs.example.test/1', background: kept}, {controller, read: async () => reads.shift()});
  assert.equal(result.capped, 'limit');
});

// Coordinator 27, 20 Dec 2026: LinkedIn's 24 h pause wins over the person's press; until it ends nothing opens and the press says why.
test('a LinkedIn job is not opened again while LinkedIn is paused: the press says why and the job stays as it was', async () => {
  const calls = [], read = async () => ({mode: 'fill', chosenAt: 'c', state: 'manual_submit_required', reason: 'captcha_runtime', manualOverride: true});
  const on = {...item({state: 'manual_submit_required', reason: 'captcha_runtime'}), url: 'https://www.linkedin.com/jobs/view/1'}, press = (what, paused) => fillAgain(what, {controller: fake(calls), read, linkedinPaused: () => paused});
  const held = await press(on, true);
  assert.deepEqual([held.ok, calls.length], [false, 0]);
  assert.match(held.error, /leaves LinkedIn alone for 24 hours/);
  assert.equal((await press(on, false)).ok, true, 'the pause is over');
  assert.equal((await press(item(), true)).ok, true, 'another site is not LinkedIn\'s');
});
