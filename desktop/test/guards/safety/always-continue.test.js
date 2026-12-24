// Guard: safety — an unfinished application continues by itself after any restart in its own mode, and nothing that was stopped, or may already have been pressed, is ever sent again.
// Owner, 19 Dec 2026, asked via AskUserQuestion: "Yes, always continue (Recommended)". One row per hold reason, played for an update, a crash, the person's own quit and a closed page, in Background and Full automation.
// Owner, 24 Dec 2026 (A136 changed, asked with choices: "Yes, once by itself"): a form held at a site's check, with its answers kept, is filled again once after a restart, in Background, and never a second time by itself.
// Owner, 22 Dec 2026 (A128): a press with no confirmation is not filled again after a restart, kept copy or not (lib/unsure-restore.js; it replaces the refill of 21 Dec, A85).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {continuesAfterRestart} from '../../../lib/background-continue.js';
import {BACKGROUND, withMax} from '../../../renderer/max-automation.js';

const T0 = Date.parse('2026-12-19T09:00:00Z'), config = {chosenAt: 'chosen-1', autoConfirmedAt: 'confirmed-1', auto: {waitMin: 0}};
const final = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'page-1'};
const url = 'https://jobs.example.test/role', session = 'session-1';

/** One job queued by this version, then `change(state)` made by hand: the state a restart finds. */
async function world(mode, change = {}, {stage = 'Kit ready', reserved = false, readiness = '', stopped = () => false} = {}) {
  const app = {id: 'app-1', url, stage, company: 'Fictional Cloud'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [];
  let time = T0, id = 0;
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return args.url === url ? app : null;
    if (entity === 'applications' && method === 'list') return [app];
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'update') { Object.assign(app, args.fields); return app; }
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(event => !args.kind || event.kind === args.kind);
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    if (entity === 'matches') return null;
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const make = () => createBackgroundApplyStore({}, {call, now: () => time, realNow: () => time, uuid: () => `attempt-${++id}`, stopped});
  const queued = await make().queue(url, session, mode, {...config, mode});
  if (reserved) events.push({app_id: app.id, kind: 'Background submit reserved'});
  app.apply_readiness = readiness;   // set after the job was queued
  sections.set('Background Apply', JSON.stringify({...queued, owner: 'old-browser', ...change}));
  time += 8 * 3600000;
  return {store: make(), app};
}
const handed = (reason, more = {}) => ({state: reason.startsWith('captcha_') ? 'manual_submit_required' : 'needs_user_handoff', manualOverride: true, reason, ...more});
const pressed = {attempt: 'a1', submittedAt: T0};

const CONTINUES = {
  'not started yet': {state: 'queued', owner: ''},
  'opening the page': {state: 'preflight'},
  filling: {state: 'filling'},
  'filled, waits for the person': {state: 'ready_for_review', readyAt: T0, signature: 'page-1'},
  'one question left': handed('incomplete_or_uncertain', {readyAt: T0}),
  'the page wants the person': handed('needs_user'),
  'the hidden browser was gone': handed('browser_session_unavailable'),
  'the judge did not answer': handed('judgment_unavailable'),
  'the page was gone': handed('page_unavailable'),
};
const STAYS = {
  stopped: handed('stopped'),
  cancelled: handed('cancelled'),
  'opened in their own browser': handed('opened_in_browser'),
  'a bot check': handed('captcha_runtime'),
  'a bot check not ruled out': handed('bot_check_unknown'),
  'the posting is gone': handed('posting_gone'),
  'no form': handed('no_form'),
  'stood still': handed('no_progress'),
  'an older version ended it (closed)': handed('app_closed'),
  'an older version ended it (update)': handed('app_updated'),
  'pressed, no confirmation': handed('submission_outcome_unknown', pressed),
  'a question, after a press': handed('incomplete_or_uncertain', pressed),
  'the person said it was not sent': handed('not_sent', {notSentAt: T0}),
  'not sent, then a question': handed('incomplete_or_uncertain', {notSentAt: T0}),
  'the person pressed': handed('needs_user', {humanSubmittedAt: T0}),
  'came back from our servers': handed('needs_user', {cloudAt: T0}),
  confirmed: {state: 'receipt_confirmed', ...pressed, receiptAt: T0},
  'held by our servers': {state: 'cloud', was: 'filling', cloudAt: T0},
};
const KEPT_QUIT = 'a quit with the form kept', AT_CHECK = ['a bot check', 'a bot check not ruled out'];
const RESTARTS = {
  'an update': store => store.interrupted(url, session, {quit: true, updated: true}),
  'an update the installer proved': store => store.interrupted(url, session, {quit: true, updated: true, resumeOnUpdate: true}),
  'a crash or the person\'s own quit': store => store.interrupted(url, session, {quit: true}),
  'a quit with the form kept': store => store.interrupted(url, session, {quit: true, kept: true}),
  'the page closed under it': store => store.restore(url, session),
};


for (const [restart, play] of Object.entries(RESTARTS)) for (const mode of ['fill', 'auto']) {
  const rows = mode === 'auto' ? {...CONTINUES, 'counting down to its Submit': {state: 'waiting_to_submit', readyAt: T0, signature: 'page-1'}} : CONTINUES;
  test(`${restart}, ${mode}: unfinished work goes on in its own mode, judged and confirmed afresh`, async t => {
    for (const [name, state] of Object.entries(rows)) await t.test(name, async () => {
      const {store} = await world(mode, state), back = await play(store);
      assert.deepEqual([back?.state, back?.mode, back?.manualOverride, back?.reason, back?.owner, back?.readyAt, back?.signature], ['queued', mode, false, '', '', 0, '']);
      assert.deepEqual([back.session, back.chosenAt, back.autoConfirmedAt || ''], [session, 'chosen-1', mode === 'auto' ? 'confirmed-1' : ''], 'its own confirmation, nobody else\'s');
      assert.equal((await store.reserve(url, session, 'new-browser', final, config)).submit, false, 'no Submit before the form is filled and judged again');
      assert.equal((await store.claim(url, session, 'new-browser')).ok, true);
      const judged = await store.ready(url, session, 'new-browser', final);
      assert.equal(judged.state, mode === 'auto' ? 'waiting_to_submit' : 'ready_for_review');
      assert.equal((await store.reserve(url, session, 'new-browser', final, config)).submit, mode === 'auto', 'then only Full automation sends, through the one gate');
      if (mode === 'auto') assert.equal((await store.reserve(url, session, 'new-browser', final, config)).submit, false, 'once');
    });
  });
  test(`${restart}, ${mode}: a stopped, settled or possibly sent job is never sent again`, async t => {
    for (const [name, state] of Object.entries(STAYS)) await t.test(name, async () => {
      if (restart === KEPT_QUIT && AT_CHECK.includes(name)) return;   // filled again once: its own test below
      const {store} = await world(mode, state);
      await play(store);
      const after = await store.read(url);
      assert.equal(after.state, state.state);
      assert.equal(after.reason || '', state.reason || '', 'it keeps its real next step');
      assert.equal((await store.claim(url, session, 'new-browser')).ok, false);
      assert.equal((await store.reserve(url, session, 'old-browser', final, config)).submit, false);
    });
    await t.test('mid-press', async () => {
      const {store} = await world(mode, {state: 'submitting', ...pressed});
      await play(store);
      const after = await store.read(url);
      assert.ok(after.state === 'submitting' || after.reason === 'submission_outcome_unknown', 'it asks whether it went');
      assert.equal((await store.claim(url, session, 'new-browser')).ok, false);
    });
    await t.test('a reservation the saved state does not show', async () => {
      const {store} = await world(mode, {state: 'filling'}, {reserved: true});
      assert.equal((await play(store))?.reason, 'submission_outcome_unknown');
    });
    await t.test('applied meanwhile', async () => {
      const {store} = await world(mode, {state: 'filling'});
      (await world(mode)).app.stage = 'Applied';
      const moved = await world(mode, {state: 'filling'});
      moved.app.stage = 'Applied';
      assert.notEqual((await play(moved.store))?.state, 'queued');
      assert.equal((await play(store))?.state, 'queued', 'positive control');
    });
  });
}

test('a job an older version queued keeps the old rule: closed, or back in Background when its form was kept, never sending by itself', async () => {
  for (const mode of ['fill', 'auto']) {
    const bare = await world(mode, {state: 'filling', continues: undefined});
    assert.equal((await bare.store.interrupted(url, session, {quit: true})).reason, 'app_closed');
    const kept = await world(mode, {state: 'ready_for_review', continues: undefined});
    const back = await kept.store.interrupted(url, session, {quit: true, kept: true});
    assert.deepEqual([back.state, back.mode, back.autoConfirmedAt || ''], ['queued', 'fill', '']);
  }
});

test('Full automation without its confirmation never continues as Full automation', async () => {
  const {store} = await world('auto', {state: 'filling', autoConfirmedAt: ''});
  assert.equal((await store.interrupted(url, session, {quit: true})).reason, 'app_closed');
});

test('a job limited to Background comes back in Background, and so does one whose limit cannot be read', async () => {
  for (const maxAutomation of ['background', 'something new', 7, null]) {
    const {store} = await world('auto', {state: 'filling', maxAutomation}), back = await store.interrupted(url, session, {quit: true});
    assert.deepEqual([back.state, back.mode, back.autoConfirmedAt], ['queued', 'fill', ''], String(maxAutomation));
    await store.claim(url, session, 'new-browser');
    assert.equal((await store.ready(url, session, 'new-browser', final)).state, 'ready_for_review');
    assert.equal((await store.reserve(url, session, 'new-browser', final, config)).submit, false);
  }
  // #4966: the limit may be only in the job's stored check, or that check may be cut off.
  for (const readiness of [withMax('', BACKGROUND), '{"v":2,"read":{"simp']) for (const play of [store => store.interrupted(url, session, {quit: true}), store => store.restore(url, session)]) {
    const {store} = await world('auto', {state: 'filling'}, {readiness}), back = await play(store);
    assert.deepEqual([back.state, back.mode, back.autoConfirmedAt, back.maxAutomation], ['queued', 'fill', '', BACKGROUND], readiness);
    assert.equal((await store.reserve(url, session, 'new-browser', final, config)).submit, false);
  }
  const {store} = await world('auto', {state: 'filling', maxAutomation: 'full'});
  assert.equal((await store.interrupted(url, session, {quit: true})).mode, 'auto', 'positive control');
});

test('a Stop wins over the restart', async () => {
  const card = await world('auto', {state: 'filling'});
  assert.equal((await card.store.interrupted(url, session, {quit: true, wasStopped: true})).reason, 'stopped');
  const now = await world('auto', {state: 'filling'}, {stopped: () => true});
  assert.equal((await now.store.interrupted(url, session, {quit: true})).reason, 'stopped');
  const other = await world('auto', {state: 'filling'});
  assert.equal(await other.store.interrupted(url, 'someone-else', {quit: true}), null);
});

// #4977: "Fill it again" goes on with the same run, so the person's press decides what a later restart does with it.
test('a job the person filled again continues after a restart, also one an older version queued; stopped again, it stays stopped', async () => {
  const {store} = await world('auto', {...handed('incomplete_or_uncertain'), continues: undefined});
  assert.equal((await store.carryOn(url, session, {mode: 'auto', pageGone: true})).state, 'queued');
  const back = await store.interrupted(url, session, {quit: true});
  assert.deepEqual([back.state, back.mode, back.autoConfirmedAt], ['queued', 'auto', 'confirmed-1']);
  const ended = await world('auto', handed('stopped'));
  assert.equal((await ended.store.interrupted(url, session, {quit: true}))?.state === 'queued', false, 'a restart never brings a stopped job back');
  assert.equal((await ended.store.carryOn(url, session, {mode: 'auto', pageGone: true})).state, 'queued', 'only their own press does');
});

// #4984: the restarted form starts with the kit's files, so a file the person chose counts as missing until the page is read holding it.
test('after a restart Full automation sends nothing while the file the person chose is not back in the form', async () => {
  const {store} = await world('auto', {state: 'waiting_to_submit', readyAt: T0, signature: 'page-1'});
  assert.equal((await store.interrupted(url, session, {quit: true})).state, 'queued');
  await store.claim(url, session, 'new-browser');
  await store.ready(url, session, 'new-browser', final);
  const answer = await store.reserve(url, session, 'new-browser', {...final, filesLeft: ['my-best-cv.pdf']}, config);
  assert.deepEqual([answer.submit, (await store.read(url)).reason], [false, 'incomplete_or_uncertain']);
});

// Coordinator 27, 20 Dec 2026 (A7): nothing visits a site that asked for a person with nobody there; their press opens the form again, in Background, for them to solve the check and submit.
test('a form stopped at a captcha or bot check opens again only by the person\'s press, in Background, and is never sent by itself', async t => {
  for (const reason of ['captcha_runtime', 'captcha_preflight', 'bot_check_unknown']) await t.test(reason, async () => {
    const held = reason === 'bot_check_unknown' ? handed(reason) : {...handed(reason), state: 'manual_submit_required'}, {store} = await world('auto', held);
    if (reason !== 'captcha_preflight') assert.equal(await store.carryOn(url, session, {mode: 'fill', pageGone: false}), null, 'its page is open: they solve it there');   // preflight: no form was reached yet
    const back = await store.carryOn(url, session, {mode: 'fill', pageGone: true});
    assert.deepEqual([back.state, back.mode, back.autoConfirmedAt, back.session], ['queued', 'fill', '', session]);
    await store.claim(url, session, 'new-browser');
    assert.equal((await store.ready(url, session, 'new-browser', final)).state, 'ready_for_review');
    assert.equal((await store.reserve(url, session, 'new-browser', final, config)).submit, false);
  });
});

test('a page lost again and again is opened twice in ten minutes, then it is the person\'s; later it may open again', () => {
  const state = {continues: 1, chosenAt: 'x', mode: 'fill', ...handed('browser_session_unavailable')}, on = (reopens, now) => continuesAfterRestart({...state, reopens}, 'Kit ready', {now});
  assert.deepEqual([on([], T0), on([T0 - 1000], T0), on([T0 - 2000, T0 - 1000], T0), on([T0 - 2000, T0 - 1000], T0 + 600000)], [true, true, false, true]);
  assert.equal(continuesAfterRestart({...state, manualOverride: false, state: 'filling', reason: '', reopens: [T0 - 2000, T0 - 1000]}, 'Kit ready', {now: T0}), true, 'a form at work when the app closed always goes on');
});

// Why (21 Dec 2026, the journey's Full automation relaunch): a form held at its question came back marked as a page cut off mid-run, which the extension refuses for a form handed to the person,
// so it was handed straight back with its page closed. A held form reopens afresh from its kept form; only a run cut off mid-way goes on as itself.
test('a form held at a question reopens afresh after a quit; a run cut off mid-way goes on as itself, in both modes', async () => {
  for (const mode of ['fill', 'auto']) {
    const held = await (await world(mode, handed('incomplete_or_uncertain'))).store.interrupted(url, session, {quit: true});
    assert.deepEqual([held.state, held.mode, held.restoredAt > 0, !held.resumedAt], ['queued', mode, true, true], `${mode}: held at a question`);
    const filling = await (await world(mode, {state: 'filling'})).store.interrupted(url, session, {quit: true});
    assert.deepEqual([filling.state, filling.mode, !filling.restoredAt, filling.resumedAt > 0], ['queued', mode, true, true], `${mode}: cut off while filling`);
    // Codex on #5035: a second restart while the reopened form still waits in the queue, and a form that had gone on once before it was held.
    const again = await (await world(mode, {state: 'queued', restoredAt: T0})).store.interrupted(url, session, {quit: true});
    assert.deepEqual([again.restoredAt > 0, !again.resumedAt], [true, true], `${mode}: restarted again before it opened`);
    const before = await (await world(mode, handed('incomplete_or_uncertain', {resumedAt: T0}))).store.interrupted(url, session, {quit: true});
    assert.deepEqual([before.restoredAt > 0, before.resumedAt], [true, T0], `${mode}: went on once before: reopened afresh, consent still the person's`);
  }
});

// Codex on #5035, 21 Dec 2026: past the limit the refusal fell through to the recovery of older runs, which opened the form again and turned Full automation into Background.
test('a held form lost again and again stays the person\'s with its own reason and mode, also when its form is kept', async t => {
  const plays = {quit: store => store.interrupted(url, session, {quit: true, kept: true}), update: store => store.interrupted(url, session, {quit: true, updated: true, resumeOnUpdate: true, kept: true}), 'page closed': store => store.restore(url, session, {kept: true})};
  for (const mode of ['fill', 'auto']) for (const [name, play] of Object.entries(plays)) await t.test(`${mode}, ${name}`, async () => {
    const at = T0 + 8 * 3600000, held = more => world(mode, handed('incomplete_or_uncertain', {readyAt: T0, ...more})), lost = await held({reopens: [at - 2000, at - 1000]});
    assert.equal(await play(lost.store), null);
    const after = await lost.store.read(url);
    assert.deepEqual([after.state, after.reason, after.mode, after.autoConfirmedAt || ''], ['needs_user_handoff', 'incomplete_or_uncertain', mode, mode === 'auto' ? 'confirmed-1' : '']);
    assert.equal((await play((await held({reopens: [at - 1000]})).store)).state, 'queued', 'positive control: one more try is left');
  });
  const stopped = await world('auto', handed('incomplete_or_uncertain'));
  assert.equal((await stopped.store.interrupted(url, session, {quit: true, kept: true, wasStopped: true})).reason, 'stopped', 'a Stop still wins');
});

test('a form held at a site\'s check, its answers kept: filled again once after a restart, in Background, and the second time it waits for the person', async () => {
  for (const mode of ['fill', 'auto']) for (const reason of ['captcha_runtime', 'captcha_preflight', 'bot_check_unknown']) {   // words-ok: our own hand-off reason ids
    const {store} = await world(mode, handed(reason)), back = await store.interrupted(url, session, {quit: true, kept: true});
    assert.deepEqual([back?.state, back?.mode, back?.manualOverride, back?.autoConfirmedAt || '', back?.reopeningNeeds], ['queued', 'fill', false, '', true], `${mode} ${reason}: back in Background, still shown as the person's`);
    assert.equal((await store.reserve(url, session, 'new-browser', final, config)).submit, false, 'nothing is sent by itself');
    // The check stands again: handed over once more, and the next restart leaves it alone.
    assert.equal((await store.claim(url, session, 'new-browser')).ok, true);
    const again = await store.handoff(url, session, 'new-browser', reason);
    assert.equal(again.reason, reason);
    assert.equal(await store.interrupted(url, session, {quit: true, kept: true}), null, 'no second try by itself');
    assert.deepEqual([(await store.read(url)).reason, (await store.read(url)).manualOverride], [reason, true]);
  }
});

test('that one refill never happens for a form with no kept answers, a pressed or sent one, a stopped one, one of our servers, an older run or LinkedIn', async () => {
  const stays = async (change, options = {}, restart = {quit: true, kept: true}) => {
    const {store, app} = await world('fill', {...handed('captcha_runtime'), ...change}, options);   // words-ok: our own hand-off reason id
    Object.assign(app, options.app);
    await store.interrupted(url, session, restart);
    return (await store.read(url)).state;
  };
  assert.equal(await stays({}, {}, {quit: true}), 'manual_submit_required', 'no kept form');
  for (const change of [pressed, {humanSubmittedAt: T0}, {notSentAt: T0}, {receiptAt: T0}, {cloudAt: T0}, {checkRefillAt: T0}]) assert.notEqual(await stays(change), 'queued', JSON.stringify(change));   // a press asks "Was it sent?" (A128), the others stay as they were
  assert.notEqual(await stays({continues: undefined}), 'queued', 'an older version\'s run keeps its own rule');
  assert.equal(await stays({}, {stopped: () => true}), 'manual_submit_required', 'a Stop');
  assert.equal(await stays({}, {app: {stage: 'Applied'}}), 'manual_submit_required', 'applied meanwhile');
  assert.equal(await stays({}, {app: {url: 'https://www.linkedin.com/jobs/view/1'}}), 'manual_submit_required', 'LinkedIn keeps its own stop');
  assert.equal(await stays({}, {reserved: true}), 'needs_user_handoff', 'a reserved press asks whether it went');
});
