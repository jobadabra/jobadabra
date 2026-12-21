// Guard: data — without the one line per Submit and per result, a site that refuses our sends (A90) cannot be told from a slow or unread reply; the line holds codes only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {confirmedInChrome} from '../../../lib/press-line.js';

const URL = 'https://jobs.example.test/acme/123?ref=x', SESSION = 's-1', OWNER = 'hidden-browser';
const judged = {answer: 'ready', step: 'final', submitControl: 'Send application', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p1'};

async function readyForm(config = {mode: 'fill', chosenAt: '2026-12-21T11:00:00Z'}) {
  const sections = new Map([['📝 Application kit', '```json\n{"eligible":true}\n```']]), events = [], lines = [];
  const clock = {at: Date.parse('2026-12-21T12:00:00Z')};
  const call = async (_s, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return {id: 'job-1', url: URL, stage: 'Kit ready'};
    if (method === 'section') return sections.get(args.name) || '';
    if (method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(e => !args.kind || e.kind === args.kind);
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const now = () => clock.at;
  const store = createBackgroundApplyStore({}, {call, now, realNow: now, uuid: () => 'attempt-1', log: (area, message, data) => { if (message === 'submit press') lines.push(data); }});
  await store.queue(URL, SESSION, config.mode, config);
  await store.claim(URL, SESSION, OWNER);
  await store.ready(URL, SESSION, OWNER, judged);
  return {store, lines, clock};
}
const said = lines => lines.map(({press, ...line}) => line);
const base = {host: 'jobs.example.test', mode: 'fill', browser: 'hidden', by: 'person'};

test('a Send and its receipt: two lines of one press, codes only, with the seconds', async () => {
  const r = await readyForm();
  await r.store.personPress(URL, SESSION, async () => ({ok: true}));
  r.clock.at += 7000;
  await r.store.receipt(URL, SESSION, 'attempt-1', true);
  assert.deepEqual(said(r.lines), [{...base, result: 'pending'}, {...base, result: 'confirmed', seconds: 7}]);
  assert.equal(r.lines[0].press, r.lines[1].press);
  assert.doesNotMatch(JSON.stringify(r.lines), /acme|123|Send application/, 'no path and no text of the page');
});

test('no confirmation is unknown, a bot check after the press is a check, and a repeated save says nothing', async () => {
  for (const [reason, result] of [['submission_outcome_unknown', 'unknown'], ['captcha_runtime', 'check']]) {
    const r = await readyForm();
    await r.store.personPress(URL, SESSION, async () => ({ok: true}));
    r.clock.at += 20000;
    await r.store.handoff(URL, SESSION, OWNER, reason);
    await r.store.handoff(URL, SESSION, OWNER, reason);
    assert.deepEqual(said(r.lines).slice(1), [{...base, result, seconds: 20}]);
  }
});

test('a button that could not be clicked says not_pressed, and a form open in its window says so', async () => {
  const r = await readyForm();
  await r.store.personPress(URL, SESSION, Object.assign(async () => ({ok: false, why: 'covered'}), {shown: true}));
  assert.deepEqual(said(r.lines), [{...base, browser: 'hidden-window', result: 'pending'}, {...base, browser: 'hidden-window', result: 'not_pressed'}]);
});

test('the person\'s Submit in their own Chrome: pending, then the page\'s refusal or the site\'s confirmation', async () => {
  const r = await readyForm(), own = {host: 'jobs.example.test', mode: 'standard', browser: 'own-chrome', by: 'person'};
  await r.store.pressedInChrome(URL, {session: SESSION, press: r.clock.at});
  await r.store.pressedInChrome(URL, {session: SESSION, press: r.clock.at});   // the click and the form's submit event
  r.clock.at += 3000;
  await r.store.pressRefused(URL, {session: SESSION, press: r.clock.at - 3000});
  assert.deepEqual(said(r.lines), [{...own, result: 'pending'}, {...own, result: 'refused', seconds: 3}]);
  const lines = [], log = (area, message, data) => lines.push(data);
  confirmedInChrome(URL, {log, now: () => r.clock.at});
  assert.deepEqual(lines, [], 'a refused press is not confirmed later');
  await r.store.pressedInChrome(URL, {session: SESSION, press: r.clock.at});
  confirmedInChrome(URL, {log, now: () => r.clock.at + 4000});
  confirmedInChrome(URL, {log, now: () => r.clock.at + 5000});
  assert.deepEqual(said(lines), [{...own, result: 'confirmed', seconds: 4}]);
});

test('Full automation\'s own press in the hidden browser says it was the app (A90)', async () => {
  const r = await readyForm({mode: 'auto', chosenAt: '2026-12-21T11:00:00Z', autoConfirmedAt: '2026-12-21T11:00:00Z'});
  r.clock.at += 60000;
  const permit = await r.store.reserve(URL, SESSION, OWNER, judged, {auto: {waitMin: 0}});
  assert.equal(permit.submit, true, permit.reason);
  r.clock.at += 9000;
  await r.store.receipt(URL, SESSION, permit.attempt, false);
  const line = {...base, mode: 'auto', by: 'app'};
  assert.deepEqual(said(r.lines), [{...line, result: 'pending'}, {...line, result: 'unknown', seconds: 9}]);
});

test('a send from our servers with no confirmation is logged too, as unknown (Codex on #5093)', async () => {
  const r = await readyForm({mode: 'auto', chosenAt: '2026-12-21T11:00:00Z', autoConfirmedAt: '2026-12-21T11:00:00Z'});
  assert.ok(await r.store.sendToCloud(URL, SESSION));
  assert.deepEqual(r.lines, [], 'handed over, not pressed yet');
  await r.store.fromCloud(URL, SESSION, {state: 'unknown'});
  assert.equal(r.lines[0].press, `cloud-${r.clock.at}`, 'the whole time: two sends never share an id');
  assert.deepEqual(said(r.lines), [{...base, mode: 'auto', browser: 'cloud', by: 'app', result: 'unknown'}]);
});

test('a form filled again after an earlier unknown press does not tell that press again after a restart (21 Dec 2026: "seconds 9484")', async () => {
  const lines = [], old = {mode: 'fill', attempt: 'attempt-1', submittedAt: 1000, handoffAt: 9_485_000, unsurePress: true, state: 'needs_user_handoff', reason: 'submission_outcome_unknown'};
  const {createPressLines} = await import('../../../lib/press-line.js');
  const after = createPressLines({log: (_area, _message, line) => lines.push(line)});   // a new run of the app: nothing said yet
  after.saved({id: 'job-1', url: URL}, old);
  assert.deepEqual(lines, []);
  after.saved({id: 'job-1', url: URL}, {...old, state: 'receipt_confirmed', reason: '', receiptAt: 9_490_000});
  assert.deepEqual(lines.map(line => line.result), ['confirmed'], 'its confirmation is news');
  after.saved({id: 'job-2', url: URL}, {...old, unsurePress: false});
  assert.equal(lines.at(-1).result, 'unknown', 'a press the quit cut off is told once, by the next start');
});
