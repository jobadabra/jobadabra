// Guard: safety — without it a press on the phone could send an application, fill one twice, or fill one the person sent, dismissed or long forgot (lib/phone-apply.js). Every name is made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {APPLY_MS, calledOff, phoneApplyFor, phoneFiller} from '../../../lib/phone-apply.js';
import {createCheckFirst} from '../../../lib/apply-check-first.js';
import {createSendOwner} from '../../../lib/send-owner.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const NOW = Date.parse('2027-01-01T10:00:00Z');
const JOB = {code: 'c1', url: 'https://jobs.example/1', title: 'Clerk', company: 'Practice Co', status: 'unreviewed'};
function world({app = null, match = {status: 'Open'}, session = null, under = false, result = {ok: true}, ready = true, store = null, can = 'yes', apps = {}, kit = {ok: true}, during = () => {}, marked = new Set(), owner = {claimStart: async () => '', give: async () => {}}} = {}) {
  const filled = [], prepared = [], now = {under, session};
  const apply = phoneApplyFor({}, {call: async (_, entity, __, {url}) => { if (store) throw store; return entity === 'applications' ? apps[url] ?? app : match; }, sessions: {byUrl: () => now.session}, started: async () => now.under,
    with: () => ({ready: () => ready, can: async () => can, prepare: async job => { prepared.push(job); await during(now); return {kit}; }, fill: async url => { filled.push(url); if (result instanceof Error) throw result; return result; }}), now: () => NOW, owner,
    marks: {has: (code, at) => marked.has(`${code} ${at}`), add: (code, at) => marked.add(`${code} ${at}`)}});
  return {apply, filled, prepared};
}

test('a job nothing was started for is filled, once; one already in Applying is left alone', async () => {
  const fresh = world();
  assert.deepEqual([await fresh.apply(JOB, NOW), fresh.filled], ['done', [JOB.url]]);
  const open = world({session: {id: 's1'}, under: true});
  assert.deepEqual([await open.apply(JOB, NOW), open.filled], ['done', []]);
});
test('sent, closed, dismissed, too old, started before: nothing is filled, and the reason is the phone\'s', async () => {
  for (const [world_, job, at, why] of [[{app: {stage: 'Applied'}}, JOB, NOW, 'sent'], [{app: {stage: 'Interviewing'}}, JOB, NOW, 'sent'], [{match: {status: 'Closed'}}, JOB, NOW, 'closed'], [{}, undefined, NOW, 'closed'],
    [{match: {status: 'Dismissed'}}, JOB, NOW, 'dismissed'], [{}, {...JOB, status: 'dismissed'}, NOW, 'dismissed'], [{}, JOB, NOW - APPLY_MS - 1, 'old'], [{}, JOB, undefined, 'old'], [{under: true}, JOB, NOW, 'other'], [{ready: false}, JOB, NOW, 'setup'], [{apps: {u2: {stage: 'Applied'}}}, {...JOB, copies: [JOB.url, 'u2']}, NOW, 'sent'], [{app: {stage: 'Applying'}}, JOB, NOW, 'other'],
    [{can: 'later'}, JOB, NOW, 'later'], [{can: 'setup'}, JOB, NOW, 'setup']]) {
    const w = world(world_);
    assert.deepEqual([await w.apply(job, at), w.filled], [why, []], why);
  }
});
test('a store that does not answer starts nothing and is asked again; a start that broke is not tried again', async () => {
  const down = world({store: new Error('down')});
  assert.deepEqual([await down.apply(JOB, NOW), down.filled], ['later', []]);
  const broke = world({result: new Error('half way')});
  assert.equal(await broke.apply(JOB, NOW), 'other');
});
test('another computer took the press, or our site did not say: nothing is filled', async () => {
  for (const [said, why] of [[false, 'elsewhere'], ['unknown', 'later']]) {
    const w = world();
    assert.deepEqual([await w.apply(JOB, NOW, async () => said), w.filled], [why, []]);
  }
});
test('no free form slot waits and a missing hidden browser is a matter of setup', async () => {
  const made = (room, browser = () => true) => phoneFiller({DEMO: false, twin: () => false, allowanceBlock: async () => null, aiNeeded: () => null, needsNotion: () => null, browser, background: {canQueue: async () => room}});
  assert.deepEqual([await made({ok: false, code: 'no-room'}).can({}), await made({ok: false, code: 'BACKGROUND_BROWSER_MISSING'}).can({}), await made({ok: true}).can({})], ['later', 'setup', 'yes']);
  assert.equal(made({ok: true}, () => false).ready(), false);
});
test('asked again after a crash, however long after: a job already in Applying is not filled again', async () => {
  const w = world({session: {id: 's1'}, under: true});
  assert.deepEqual([await w.apply(JOB, NOW - APPLY_MS - 1), w.filled], ['done', []]);
});
test('a computer that comes back after 4 days does not fill an asking it had taken', async () => {
  const w = world(); let claims = 0;
  assert.deepEqual([await w.apply(JOB, NOW - 4 * 86400_000, async () => { claims += 1; return true; }), w.filled, claims], ['old', [], 0]);
});
test('the computer was off and our server sent the job: the site is asked first and nothing is filled', async () => {
  for (const [answer, why] of [[{ok: true, turn: 2, sent: {state: 'unknown', ended: 'no_word'}}, 'sent'], [{ok: false, status: 409, error: 'server'}, 'later'], [{ok: false, status: 409, error: 'sending'}, 'later'], [{ok: false}, 'later'],
    [{ok: true, turn: 2, sent: null}, 'done'], [{ok: true, turn: 2, sent: {state: 'not_submitted', ended: 'person_not_sent'}}, 'done']]) {
    const asked = [], kept = {}, storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch)};
    const w = world({owner: createSendOwner(storage, {on: () => true, there: () => false, log: () => {}, site: async (_, body) => { asked.push(body.do); return body.do === 'take' ? answer : {ok: true}; }})});
    assert.deepEqual([await w.apply(JOB, NOW), w.filled.length], [why, why === 'done' ? 1 : 0], JSON.stringify(answer));
    assert.equal(asked[0], 'take');
    if (why === 'sent') assert.deepEqual(asked, ['take', 'give'], 'nothing is kept held');
  }
});
test('nothing is filled beside a batch being prepared or waiting for the person\'s yes; a session that appeared meanwhile is left as it is', async () => {
  const filler = phoneFiller({DEMO: false, twin: () => false, browser: () => true, allowanceBlock: async () => null, aiNeeded: () => null, needsNotion: () => null, held: url => url === JOB.url, background: {canQueue: async () => ({ok: true})}});
  assert.deepEqual([await filler.can({url: JOB.url}), await filler.can({url: 'https://jobs.example/2'})], ['later', 'yes']);
  const w = world({result: {ok: false, outcomes: [{status: 'already-queued'}]}});
  assert.equal(await w.apply(JOB, NOW), 'done');
});
test('a batch cancelled on the computer after the press ends it; a press made afterwards runs', async () => {
  const held = createCheckFirst({read: async () => null, enqueue: async () => ({}), openInChrome: async () => ({}), calledOff: what => calledOff(what, NOW)});
  const {check} = await held.hold([{url: JOB.url}]);
  held.cancel(check.plan);
  const w = world(), code = (await import('../../../lib/job-code.js')).jobCode(JOB.url);
  assert.deepEqual([await w.apply({...JOB, code}, NOW - 1000), w.filled.length], ['other', 0]);
  assert.deepEqual([await w.apply({...JOB, code}, NOW + 1000), w.filled.length], ['done', 1]);
});
test('a computer that does not get the press never touches the job\'s hold at our site', async () => {
  const asked = [], w = world({owner: {claimStart: async () => { asked.push('take'); return ''; }, give: async () => asked.push('give')}});
  assert.deepEqual([await w.apply(JOB, NOW, async () => false), asked], ['elsewhere', []]);
});
test('taken, then the site says reserved or nothing, or the app quits: it waits for the same computer, and no other takes it', async () => {
  let takenBy = '';   // the site's record, as api/phone-copy.js keeps it: the first computer, and it again
  const claim = by => async () => (takenBy ||= by) === by;
  for (const said of ['wait', 'quit']) {
    takenBy = '';
    const down = world({owner: {claimStart: async () => { if (said === 'quit') throw new Error('gone'); return said; }, give: async () => {}}}), other = world(), back = world();
    assert.deepEqual([await down.apply(JOB, NOW, claim('a')), down.filled.length], ['later', 0], said);
    assert.deepEqual([await other.apply(JOB, NOW, claim('b')), other.filled.length], ['elsewhere', 0], said);
    assert.deepEqual([await back.apply(JOB, NOW, claim('a')), back.filled.length], ['done', 1], said);
  }
});
test('whatever Settings say, the phone\'s press queues Background automation with no Full automation confirmation', async () => {
  const queued = [];
  const filler = phoneFiller({DEMO: false, browser: () => true, twin: () => false, allowanceBlock: async () => null, aiNeeded: () => null, needsNotion: () => null, storage: {settings: () => ({apply: {mode: 'auto', autoConfirmedAt: '2026-12-01', chosenAt: '2026-12-01'}})},
    background: {enqueue: async (...args) => { queued.push(args); return {ok: true}; }}, applyRunner: {applyOne: async (_, url, details, {hidden}) => hidden.enqueue([{url, ...details}], hidden.applyMode)}, clock: () => NOW});
  assert.equal(filler.ready(), true);
  await filler.fill(JOB.url, {title: 'Clerk'});
  const [[jobs, mode, batch, eligibility]] = queued;
  assert.deepEqual([jobs.length, mode, batch.autoConfirmedAt, batch.linkedinConfirmedAt, eligibility], [1, 'fill', '', '', {allowIneligible: false}]);
});
test('the app says it can take the press only when it can fill', () => {
  const made = more => phoneFiller({DEMO: false, browser: () => true, twin: () => false, aiNeeded: () => null, needsNotion: () => null, ...more}).ready();
  assert.deepEqual([made({}), made({DEMO: true}), made({twin: () => true}), made({aiNeeded: () => ({ok: false})})], [true, false, false, false]);
});
test('taken, started, then the app dies before it answers: the same computer looks again and no second form is opened', async () => {
  for (const [after, why] of [[{session: {id: 's1'}, under: true}, 'done'], [{under: true}, 'other'], [{app: {stage: 'Applying'}}, 'other'], [{}, 'done']]) {
    const w = world(after);   // what this computer finds after the restart; the last one: it died before anything was written
    assert.deepEqual([await w.apply(JOB, NOW, async () => true), w.filled.length], [why, Object.keys(after).length ? 0 : 1], JSON.stringify(after));
  }
});
test('the job is readied first, as the app\'s own Apply does: not ready or not for them, nothing is filled', async () => {
  for (const [kit, why] of [[{ok: false, error: 'not eligible'}, 'other'], [{ok: false, refused: true}, 'setup'], [{ok: false, needsAi: true}, 'setup']]) {
    const w = world({kit});
    assert.deepEqual([await w.apply(JOB, NOW), w.filled], [why, []], why);
  }
  const saved = world({app: {stage: 'Saved'}});   // saved, no kit yet: drafted before anything is filled
  await saved.apply(JOB, NOW);
  assert.deepEqual([saved.prepared.length, saved.prepared[0].kit, saved.filled], [1, false, [JOB.url]]);
  const drafted = world({app: {stage: 'Kit ready'}});
  await drafted.apply(JOB, NOW);
  assert.equal(drafted.prepared[0].kit, true, 'a kit there is not drafted again');
});
test('what happened on the computer while the job was readied stands', async () => {
  for (const [during, why] of [[now => { now.session = {id: 's1'}; }, 'done'], [now => { now.under = true; }, 'other'], [() => calledOff({all: true}, NOW + 1), 'other']]) {
    const w = world({during});
    assert.deepEqual([await w.apply({...JOB, code: 'c9'}, NOW), w.filled], [why, []], why);
  }
});
test('Cancel all ends a press made before it; a press made afterwards runs', async () => {
  calledOff({all: true}, NOW + 10);
  const before = world(), after = world();
  assert.deepEqual([await before.apply(JOB, NOW), await after.apply(JOB, NOW + 20)], ['other', 'done']);
});
test('a start this computer already made is never made again: a lost answer after a start that broke, or a restart before its row is back', async () => {
  const AT = NOW + 100, marked = new Set(), broke = world({marked, result: new Error('half way')});
  assert.deepEqual([await broke.apply(JOB, AT), broke.filled.length], ['other', 1]);
  const again = world({marked}), running = world({marked, under: true});
  assert.deepEqual([await again.apply(JOB, AT), again.filled], ['other', []]);
  assert.deepEqual([await running.apply(JOB, AT), running.filled], ['done', []]);
});
test('a job only found by a search has no application until the readiness step makes one: the real queue then takes it', async () => {
  const apps = new Map(), sections = new Map();
  const store = createBackgroundApplyStore({}, {log: () => {}, sendOwner: {hold: async () => {}, saved: () => {}}, call: async (_, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return apps.get(args.url) || null;
    if (entity === 'applications' && method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    return entity === 'events' && method === 'list' ? [] : null;
  }});
  const config = {mode: 'fill', chosenAt: '2027-01-01T10:00:00Z'}, job = {code: 'c2', url: 'https://jobs.example/found', title: 'Clerk', company: 'Practice Co'};
  await assert.rejects(store.queue(job.url, 's0', 'fill', config), /no Application record/);
  let queued = null;
  const apply = phoneApplyFor({}, {call: async (_, entity, __, {url}) => (entity === 'applications' ? apps.get(url) || null : {status: 'Open'}), sessions: {byUrl: () => null}, started: async () => false, now: () => NOW,
    owner: {claimStart: async () => '', give: async () => {}}, marks: {has: () => false, add: () => {}},
    with: () => ({ready: () => true, can: async () => 'yes', prepare: async () => { apps.set(job.url, {id: 'a1', url: job.url, stage: 'Kit ready'}); return {kit: {ok: true}}; },
      fill: async url => { queued = await store.queue(url, 's1', 'fill', config); return {ok: true}; }})});
  assert.deepEqual([await apply(job, NOW + 100), queued?.state, queued?.mode], ['done', 'queued', 'fill']);
});
// The run kept from an earlier try: one that surely sent nothing starts again; anything else, and a run whose Submit was reserved, does not.
test('an ended run that sent nothing is filled again; an unsure one or a reserved Submit never is', async () => {
  const press = async (reason, reserved = [], state = 'needs_user_handoff', more = {}) => {
    const filled = [], kept = JSON.stringify({version: 1, session: 's0', mode: 'fill', state, manualOverride: true, reason, ...more});
    const apply = phoneApplyFor({}, {call: async (_, entity, method) => (entity === 'applications' ? (method === 'get' ? {id: 'a1', url: JOB.url, stage: 'Kit ready'} : kept) : entity === 'events' ? reserved : {status: 'Open'}),
      sessions: {byUrl: () => null}, night: async () => ({ok: false}), now: () => NOW, owner: {claimStart: async () => '', give: async () => {}}, marks: {has: () => false, add: () => {}},
      with: () => ({ready: () => true, can: async () => 'yes', prepare: async () => ({kit: {ok: true}}), fill: async url => { filled.push(url); return {ok: true}; }})});
    return [await apply(JOB, NOW + 100), filled.length];   // pressed after the Cancel all of the tests above
  };
  assert.deepEqual([await press('cancelled'), await press('no_progress')], [['done', 1], ['done', 1]]);
  assert.deepEqual(await press('not_sent', [{app_id: 'a1', source_id: 'p1'}], 'needs_user_handoff', {notSentAt: NOW - 60_000, settledPresses: ['p1']}), ['done', 1]);   // their word settles that one press
  assert.deepEqual(await press('incomplete_or_uncertain'), ['other', 0]);
  assert.deepEqual([await press('server_needs_you'), await press('captcha_runtime', [], 'manual_submit_required'), await press('something_new')], [['other', 0], ['other', 0], ['other', 0]]);
  assert.deepEqual(await press('cancelled', [{app_id: 'a1', source_id: 'p1'}]), ['other', 0]);
});
test('a job they are not eligible for is not filled: said by the draft, already on the record, or on the Jobs row', async () => {
  const no = '⛔ Not eligible: needs sponsorship';
  for (const [more, job, drafts] of [[{kit: {ok: true, ineligible: 'needs sponsorship'}}, JOB, 1], [{app: {stage: 'Kit ready', next_step: no}}, JOB, 0], [{}, {...JOB, ineligible: 'needs sponsorship'}, 0]]) {
    const w = world(more);
    assert.deepEqual([await w.apply(job, NOW + 100), w.filled, w.prepared.length], ['eligible', [], drafts]);
  }
});
test('a job our server already sent costs no AI, and one not filled after all is let go at our site', async () => {
  const sent = world({owner: {claimStart: async () => 'sent', give: async () => {}}});
  assert.deepEqual([await sent.apply(JOB, NOW + 100), sent.prepared.length, sent.filled], ['sent', 0, []]);
  const given = [], no = world({kit: {ok: false}, owner: {claimStart: async () => '', give: async url => given.push(url)}});
  assert.deepEqual([await no.apply(JOB, NOW + 100), given], ['other', [JOB.url]]);
});
test('a Stop is still a Stop after a restart, and a press this computer never claimed leaves the job\'s hold alone', async () => {
  const kept = {phoneCalledOff: {all: 0, jobs: {c7: NOW + 500}}}, storage = {settings: () => kept};
  const restarted = phoneApplyFor(storage, {call: async () => null, sessions: {byUrl: () => null}, started: async () => false, now: () => NOW, marks: {has: () => false, add: () => {}}});
  assert.equal(await restarted({...JOB, code: 'c7'}, NOW + 400), 'other');
  const given = [], owner = {claimStart: async () => '', give: async url => given.push(url)};
  for (const [more, claim] of [[{can: 'later'}, undefined], [{}, async () => 'unknown']]) await world({...more, owner}).apply(JOB, NOW + 600, claim);
  assert.deepEqual(given, []);
});
