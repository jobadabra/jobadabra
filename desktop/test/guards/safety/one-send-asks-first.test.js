// Guard: safety — one application has one owner and one Send: with Always on, this computer never presses Submit without our site's permit, and says how each Send ended until the site has heard it.
// The app's own store and lock client; the site is a stand-in with the route's own rules (jobadabra-web api/ready-lock.js), the engine and the page's button are fakes.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {jobCode} from '../../../lib/job-code.js';
import {lock} from '../../../lib/ready-site.js';
import {attemptOf, createSendOwner, endWord, movedInstall} from '../../../lib/send-owner.js';

const URL = 'https://jobs.example.test/one', JOB = jobCode(URL), OWNER = 'hidden-browser';
const judged = {answer: 'ready', step: 'final', submitControl: 'Send application', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p1'};
const config = {mode: 'auto', chosenAt: '2026-12-23T10:00:00Z', autoConfirmedAt: '2026-12-23T10:00:01Z', auto: {waitMin: 0}};

/** What the site keeps of how a Send ended, or of the person's answer. -> false: there is no Send to answer. */
function heard(site, {do: what, sent, attempt, ended}) {
  if (what === 'answer') { if (site.sent) Object.assign(site.sent, sent ? {ended: 'person_sent', state: 'submitted'} : {ended: 'person_not_sent', state: 'not_submitted'}); return !!site.sent; }
  if (!site.sent || (site.sent.attempt !== attempt && ['person_not_sent', 'not_taken'].includes(site.sent.ended))) site.sent = {attempt, ended};
  else if (ended === 'confirmed') Object.assign(site.sent, {ended, state: 'submitted'});
  else if (site.sent.attempt === attempt && !site.sent.ended) site.sent.ended = ended;
  return true;
}
/** The site: one lock and one attempt for the job. `down`: it does not answer. */
function fakeSite() {
  const site = {down: false, busy: false, lock: null, sent: null, calls: [], turn: 1_700_000_000};
  const no = (error, more = {}) => ({ok: false, status: 409, error, ...more}), yes = more => ({ok: true, ...more});
  site.call = async (_storage, body) => {
    if (site.down) return {ok: false, error: 'Could not reach Jobadabra just now.'};
    site.calls.push(body);
    if (body.do === 'take') { if (site.lock?.owner === 'server') return no('server'); site.lock = {owner: 'computer', turn: ++site.turn}; return yes({turn: site.turn}); }
    if (body.do === 'answer' && site.busy) return no('sending');   // that Send is still on its way: nothing was recorded
    if (body.do === 'answer' || body.do === 'told') return heard(site, body) ? yes() : no('no send');
    if (site.lock?.owner !== 'computer' || site.lock.turn !== body.turn) return no('old_turn');
    if (body.do === 'give') { site.lock = null; return yes(); }
    if (body.do === 'renew') return yes({turn: body.turn});
    const {sent} = site;
    if (!sent || (sent.attempt === body.attempt && sent.ended === 'not_taken') || (body.person && sent.attempt !== body.attempt && ['person_not_sent', 'not_taken'].includes(sent.ended))) site.sent = {attempt: body.attempt, ended: ''};
    return site.sent.attempt === body.attempt && !site.sent.ended ? yes({attempt: body.attempt}) : no('already', {sent: {state: site.sent.state || 'unknown', ended: site.sent.ended}});
  };
  return site;
}

function rig({mode = 'auto', alwaysOn = true, moved = false, site = fakeSite(), letGo = async () => ({ok: false})} = {}) {
  const sections = new Map([['job-1:📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], kept = {}, clock = {now: Date.parse('2026-12-23T12:00:00Z')};
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch)};
  const call = async (_s, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return args.url === URL ? {id: 'job-1', url: URL, stage: 'Kit ready', fit: 90} : null;
    if (method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
    if (method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(e => !args.kind || e.kind === args.kind);
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    if (entity === 'matches') return null;
    throw new Error(`unexpected ${entity}.${method}`);
  };
  let n = 0;
  const start = () => { const sendOwner = createSendOwner(storage, {site: site.call, on: () => alwaysOn, moved: () => moved, there: () => false, letGo, now: () => clock.now, log: () => {}});   // a new one is the app started again
    return {sendOwner, store: createBackgroundApplyStore(storage, {call, now: () => clock.now, realNow: () => clock.now, uuid: () => `attempt-${++n}`, sendOwner, log: () => {}})}; };
  const fill = async (store, session) => {
    await store.queue(URL, session, mode, {...config, mode});
    assert.equal((await store.claim(URL, session, OWNER)).ok, true);
    await store.ready(URL, session, OWNER, judged);
  };
  const auto = (store, session) => store.reserve(URL, session, OWNER, judged, config);
  return {site, kept, clock, start, fill, auto};
}
const settled = () => new Promise(resolve => setTimeout(resolve, 5));

test('Full automation: no answer from our site means no press; the Send goes out once it answers, also after a restart', async () => {
  const r = rig(), {store} = r.start();
  await r.fill(store, 's1');
  r.site.down = true;
  const held = await r.auto(store, 's1');
  assert.deepEqual([held.submit, held.reason, held.state], [false, 'waiting', 'waiting_to_submit']);
  assert.equal((await store.read(URL)).sendWaits, true, 'the card says that it waits');
  r.site.down = false;
  r.clock.now += 60_000;
  const again = r.start();
  assert.equal((await r.auto(again.store, 's1')).submit, true);
  const state = await again.store.read(URL);
  assert.deepEqual([state.state, state.sendWaits], ['submitting', undefined]);
  assert.equal(r.site.sent.attempt, attemptOf({session: 's1'}), 'the same attempt, however often it was asked');
});

test('a moved account asks before every Send also with Always on off, and with no answer nothing is sent', async () => {
  const r = rig({alwaysOn: false, moved: true}), {store} = r.start();
  await r.fill(store, 's1');
  r.site.down = true;
  assert.equal((await r.auto(store, 's1')).submit, false);
  r.site.down = false;
  r.clock.now += 60_000;
  assert.equal((await r.auto(r.start().store, 's1')).submit, true);
  assert.equal(r.site.sent.attempt, attemptOf({session: 's1'}));
});

test('a computer counts as moved when its data is on our servers, and only on a real install', () => {
  const on = store => ({settings: () => ({store})});
  assert.deepEqual([movedInstall(on('server'), () => true), movedInstall(on('notion'), () => true), movedInstall(on('sqlite'), () => true), movedInstall(on('server'), () => false)], [true, false, false, false]);
});

test('a permit whose answer got lost is found again, not refused as a second Send', async () => {
  const r = rig(), {store} = r.start();
  await r.fill(store, 's1');
  await settled();
  const real = r.site.call; let lost = 0;
  r.site.call = async (...args) => { const got = await real(...args); if (args[1].do === 'send' && !lost++) return {ok: false}; return got; };
  const {store: next} = r.start();
  assert.equal((await r.auto(next, 's1')).submit, false);
  r.clock.now += 60_000;
  assert.equal((await r.auto(next, 's1')).submit, true);
});

test('the person\'s Send with our site silent presses nothing, says so, and never goes out later by itself', async () => {
  const r = rig({mode: 'fill'}), {store} = r.start(); let pressed = 0;
  await r.fill(store, 's1');
  r.site.down = true;
  assert.deepEqual(await store.personPress(URL, 's1', async () => { pressed++; return {ok: true}; }), {ok: false, why: 'silent'});
  const state = await store.read(URL);
  assert.deepEqual([pressed, state.state, state.sendWaits], [0, 'ready_for_review', true]);
  r.site.down = false;
  assert.equal((await r.auto(store, 's1')).submit, false, 'only their own press sends it');
  assert.equal((await store.personPress(URL, 's1', async () => { pressed++; return {ok: true}; })).ok, true);
  assert.equal(pressed, 1);
});

test('our server already sent it: this computer never presses, and the person is asked', async () => {
  for (const mode of ['auto', 'fill']) {
    const r = rig({mode}), {store} = r.start(); let pressed = 0;
    r.site.sent = {attempt: 'the-servers', ended: 'no_word'};
    await r.fill(store, 's1');
    const got = mode === 'auto' ? await r.auto(store, 's1') : await store.personPress(URL, 's1', async () => { pressed++; return {ok: true}; });
    assert.equal(!!(got.submit || got.ok), false);
    assert.equal(pressed, 0);
    assert.equal((await store.read(URL)).reason, 'submission_outcome_unknown');
  }
});

test('after the person\'s "It was not sent" their own Send goes, also when the site heard it late', async () => {
  const r = rig({mode: 'fill'}), {store} = r.start();
  await r.fill(store, 's1');
  await store.personPress(URL, 's1', async () => ({ok: true}));
  await store.handoff(URL, 's1', OWNER, 'submission_outcome_unknown');
  await settled();
  assert.equal(r.site.sent.ended, 'no_word');
  r.site.down = true;
  await store.notSent(URL);
  await settled();
  assert.equal(r.kept.sendWords.length, 1, 'kept until the site has heard it');
  r.site.down = false;
  const {store: next} = r.start();
  await r.fill(next, 's2');
  assert.equal((await next.personPress(URL, 's2', async () => ({ok: true}))).ok, true);
  const [asked] = r.site.calls.filter(call => call.do === 'send'), heard = r.site.calls.filter(call => call.do === 'answer').at(-1);
  assert.equal(heard.attempt, asked.attempt, 'the "No" names the Send they were asked about');
  assert.equal(r.kept.sendWords.length, 0);
});

test('a press that did not happen leaves the same Send open; a confirmed one is told and the job given back', async () => {
  const r = rig({mode: 'fill'}), {store} = r.start();
  await r.fill(store, 's1');
  assert.equal((await store.personPress(URL, 's1', async () => ({ok: false, why: 'covered'}))).why, 'covered');
  await settled();
  assert.equal(r.site.sent.ended, 'not_taken');
  assert.equal((await store.personPress(URL, 's1', async () => ({ok: true}))).ok, true);
  await store.humanReceipt(URL, 's1', OWNER, r.clock.now);
  await settled();
  assert.deepEqual([r.site.sent.ended, r.site.lock], ['confirmed', null]);
});

test('our server holds the form: Full automation leaves it to the person, whose Send closes that copy first', async () => {
  const site = fakeSite(), closed = [];
  const r = rig({site, letGo: async (_s, job) => { closed.push(job); site.lock = null; return {ok: true}; }}), {store} = r.start();
  site.lock = {owner: 'server', turn: 9};
  await r.fill(store, 's1');
  assert.equal((await r.auto(store, 's1')).submit, false);
  const state = await store.read(URL);
  assert.deepEqual([state.mode, state.state, closed.length], ['fill', 'ready_for_review', 0]);
  assert.equal((await store.personPress(URL, 's1', async () => ({ok: true}))).ok, true);
  assert.deepEqual(closed, [JOB]);
});

test('a job handed to our server is given back before it is marked, and the server\'s own turn is never undone', async () => {
  const r = rig(), {store, sendOwner} = r.start();
  await r.fill(store, 's1');
  await settled();
  assert.equal(r.site.lock.owner, 'computer');
  assert.equal((await store.sendToCloud(URL, 's1')).state, 'cloud');
  assert.equal(r.site.lock, null);
  r.site.lock = {owner: 'server', turn: 9};
  await sendOwner.renew();
  assert.deepEqual(r.site.lock, {owner: 'server', turn: 9});
});

test('the lock moved on while this computer slept: its old turn sends nothing, by itself or by the person', async () => {
  for (const mode of ['auto', 'fill']) {
    const r = rig({mode}), {store} = r.start(); let pressed = 0;
    const send = () => (mode === 'auto' ? r.auto(store, 's1') : store.personPress(URL, 's1', async () => { pressed++; return {ok: true}; }));
    await r.fill(store, 's1');
    await settled();
    const old = r.site.lock.turn;
    r.clock.now += 10 * 60_000;
    r.site.lock = {owner: 'server', turn: old + 1};   // 3 minutes of silence, and our server took it
    const got = await send();
    assert.equal(!!(got.submit || got.ok), false);
    assert.deepEqual([pressed, r.site.sent, r.site.lock], [0, null, {owner: 'server', turn: old + 1}]);
    assert.equal(r.site.calls.filter(call => call.do === 'send').at(-1).turn, old, 'it asked with the turn it had, and was refused');
  }
});

test('a Send pressed with its result unknown never becomes free because time ran out or the app started again', async () => {
  const r = rig({mode: 'fill'}), {store} = r.start(); let pressed = 0;
  const press = async () => { pressed++; return {ok: true}; };
  await r.fill(store, 's1');
  assert.equal((await store.personPress(URL, 's1', press)).ok, true);
  r.clock.now += 24 * 3600_000;
  r.site.lock = null;   // the lock ran out long ago
  const {store: next} = r.start();
  assert.equal((await next.interrupted(URL, 's1', {quit: true})).reason, 'submission_outcome_unknown');
  assert.equal((await next.personPress(URL, 's1', press)).ok, false);
  await settled();
  assert.equal(r.site.sent.ended, 'no_word');
  // Another run of the same job, as from a computer whose own record was lost: the site alone still refuses it.
  const other = rig({mode: 'auto', site: r.site}), {store: fresh} = other.start();
  await other.fill(fresh, 's9');
  assert.equal((await other.auto(fresh, 's9')).submit, false);
  assert.equal((await fresh.read(URL)).reason, 'submission_outcome_unknown');
  assert.equal(pressed, 1);
});

test('a Send in the person\'s own Chrome is told to our site at once, or when it is back, and nobody else sends the job', async () => {
  const r = rig(), {store} = r.start(), press = {session: 'c1', press: 1_766_490_000_000};
  r.site.down = true;
  await store.pressedInChrome(URL, press);
  await store.pressedInChrome(URL, {...press, press: press.press + 90_000});   // pressed again while no answer came: the same Send
  await settled();
  assert.equal(r.site.sent, null);
  r.site.down = false;
  const again = r.start();   // the app was closed meanwhile
  await again.sendOwner.renew();
  assert.equal(r.site.sent.ended, 'no_word');
  assert.deepEqual(r.site.calls.map(call => call.do), ['told']);
  assert.deepEqual(await again.sendOwner.ask(URL, attemptOf({session: 's2'})), {ok: false, why: 'sent'});
  assert.deepEqual(await again.sendOwner.ask(URL, attemptOf({session: 's2'}), {person: true}), {ok: false, why: 'sent'});
  again.sendOwner.chromeEnded(URL, 'confirmed');
  await settled();
  assert.equal(r.site.sent.ended, 'confirmed');
  assert.deepEqual(r.kept.chromeSends, {}, 'settled: nothing is kept');
});

test('a Send in Chrome the page refused, or the person says did not go: only their own Send may follow', async () => {
  for (const end of [r => r.store.pressRefused(URL, {session: 'c1', press: 5}), r => r.store.notSent(URL)]) {
    const r = rig(), app = r.start();
    await app.store.pressedInChrome(URL, {session: 'c1', press: 5});
    await end(app);
    await settled();
    assert.equal(r.site.sent.ended, 'person_not_sent');
    assert.deepEqual(await app.sendOwner.ask(URL, attemptOf({session: 's2'})), {ok: false, why: 'person'});
    assert.equal((await app.sendOwner.ask(URL, attemptOf({session: 's2'}), {person: true})).ok, true);
  }
  const r = rig(), app = r.start();
  await app.store.pressedInChrome(URL, {session: 'c1', press: 5});
  app.sendOwner.chromeEnded(URL, 'yes');
  await settled();
  assert.equal(r.site.sent.ended, 'person_sent');
  assert.deepEqual(await app.sendOwner.ask(URL, attemptOf({session: 's2'}), {person: true}), {ok: false, why: 'sent'});
});

test('a job marked Applied without a Send in Chrome says nothing of Chrome, and without Always on nothing is told', async () => {
  const r = rig(), app = r.start();
  app.sendOwner.chromeEnded(URL, 'confirmed');
  const off = rig({alwaysOn: false}), alone = off.start();
  await alone.store.pressedInChrome(URL, {session: 'c1', press: 5});
  alone.sendOwner.chromeEnded(URL, 'yes');
  await settled();
  assert.deepEqual([r.site.calls, off.site.calls], [[], []]);
});

test('after an import, until our site said whether Always on runs: the Send waits for the site, by itself and by the person', async t => {
  for (const name of ['CI', 'JOBADABRA_E2E', 'JOBADABRA_SMOKE', 'JOBADABRA_DEMO']) { const was = process.env[name]; delete process.env[name]; if (was !== undefined) t.after(() => { process.env[name] = was; }); }
  const ask = async (hostedSearch, got, person) => {
    const kept = {hostedSearch}, asked = [];
    const owner = createSendOwner({settings: () => kept, saveSettings: patch => Object.assign(kept, patch)}, {site: async (_s, body) => { asked.push(body.do); return got; }, log: () => {}});
    return {...await owner.ask(URL, 'attempt-1', {person}), asked: asked.length > 0};
  };
  for (const person of [true, false]) {
    assert.deepEqual(await ask({on: false, ask: {owed: false}}, {ok: false}, person), {ok: false, why: 'silent', asked: true}, 'not known, and no answer');
    assert.deepEqual(await ask({on: false, ask: {owed: true}}, {ok: true, turn: 1}, person), {ok: true, attempt: 'attempt-1', asked: true}, 'not known, and the site allows it');
    assert.deepEqual(await ask({on: false}, {ok: false}, person), {ok: true, attempt: '', asked: false}, 'known to be off');
  }
});

test('without Always on nothing is asked and the Send goes as before; only the job\'s code ever leaves', async () => {
  const off = rig({alwaysOn: false}), {store} = off.start();
  await off.fill(store, 's1');
  assert.equal((await off.auto(store, 's1')).submit, true);
  await store.receipt(URL, 's1', (await store.read(URL)).attempt, true);
  await settled();
  assert.deepEqual([off.site.calls.length, off.kept.sendWords], [0, undefined], 'nor is it told how the Send ended');
  const on = rig(), started = on.start();
  await on.fill(started.store, 's1');
  await on.auto(started.store, 's1');
  assert.ok(on.site.calls.length > 1);
  assert.doesNotMatch(JSON.stringify(on.site.calls), /example\.test|Send application/);
});

test('through the app\'s own call to the site: each refusal arrives with why, and a site in trouble is no answer', async () => {
  const storage = {settings: () => ({}), saveSettings: () => {}, secret: () => 'JPF1.00000000-0000-4000-8000-000000000000.fictional'};
  let answer; const asked = [];
  const fetcher = async (url, init) => { asked.push([new globalThis.URL(url).pathname, init.method]); const {do: what} = JSON.parse(init.body), [status, body] = what === 'take' ? [200, {ok: true, turn: 7}] : answer; return new Response(JSON.stringify(body), {status}); };
  const why = async (status, body) => { answer = [status, body]; return (await createSendOwner(storage, {site: (from, given) => lock(from, given, {fetcher}), on: () => true, there: () => false, log: () => {}}).ask(URL, attemptOf({session: 's1'}))).why || ''; };
  assert.equal(await why(200, {ok: true}), '');
  assert.equal(await why(409, {ok: false, error: 'already', sent: {state: 'not_submitted', ended: 'person_not_sent'}}), 'person');
  assert.equal(await why(409, {ok: false, error: 'already', sent: {state: 'unknown', ended: 'not_taken'}}), 'person');
  assert.equal(await why(409, {ok: false, error: 'already', sent: {state: 'unknown', ended: 'no_word'}}), 'sent');
  assert.equal(await why(503, {}), 'silent');
  assert.deepEqual([...new Set(asked.map(String))], ['/api/ready/lock,POST']);
});

test('the site hears how a Send ended in its own words', () => {
  const unknown = {siteAttempt: 'a', state: 'needs_user_handoff', reason: 'submission_outcome_unknown'};
  assert.equal(endWord({...unknown, afterPress: 'moved'}), 'moved_on');
  assert.equal(endWord({...unknown, afterPress: 'form'}), 'form_open');
  assert.equal(endWord(unknown), 'no_word');
  assert.equal(endWord({siteAttempt: 'a', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', refusedPress: 'x', attempt: ''}), 'not_taken');
  assert.equal(endWord({siteAttempt: 'a', state: 'submitting'}), '');
  assert.equal(endWord({state: 'receipt_confirmed'}), '', 'a Send that asked nobody is told to nobody');
});

// The site refuses an answer while that Send is still on its way (409 `sending`, jobadabra-web api/ready-lock.js): nothing was recorded, so the word is still owed.
const words = r => (r.kept.sendWords || []).map(each => each.do === 'answer' ? `answer ${each.sent}` : `told ${each.ended}`);
async function saidNoTooSoon({log} = {}) {
  const r = rig({mode: 'fill'});
  const sendOwner = createSendOwner({settings: () => r.kept, saveSettings: patch => Object.assign(r.kept, patch)}, {site: (...args) => r.site.call(...args), on: () => true, there: () => false, now: () => r.clock.now, log: log || (() => {})});
  sendOwner.tell(URL, 'a1', 'no_word');
  await settled();
  r.site.busy = true;
  sendOwner.saidNo(URL, r.clock.now);
  await settled();
  return {r, sendOwner};
}

test('a "No" refused because the Send is still on its way is told again, and holds nothing back', async () => {
  const {r, sendOwner} = await saidNoTooSoon();
  assert.deepEqual(words(r), ['answer false']);
  sendOwner.tell('https://jobs.example.test/two', 'b1', 'no_word');   // another job's word behind it
  sendOwner.tell(URL, 'a1', 'form_open');   // and this job's own, which may be what settles it
  await settled();
  assert.deepEqual([words(r), r.site.calls.filter(call => call.do === 'told').length], [['answer false'], 3]);
  r.site.busy = false;
  await sendOwner.renew();
  assert.deepEqual([words(r), r.site.sent.ended], [[], 'person_not_sent']);
});

test('while a "No" is owed, no Send of that job goes, also not the person\'s own; other jobs are not slowed', async () => {
  const {r, sendOwner} = await saidNoTooSoon();
  for (const person of [false, true]) assert.deepEqual(await sendOwner.ask(URL, attemptOf({session: 's2'}), {person}), {ok: false, why: 'silent'});
  assert.equal(r.site.calls.filter(call => call.do === 'send').length, 0);
  assert.equal((await sendOwner.ask('https://jobs.example.test/two', attemptOf({session: 's3'}))).why === 'silent', false, 'the site answers: no quiet spell for the others');
});

test('any other refusal is heard as before', async () => {
  const r = rig(), {sendOwner} = r.start();
  sendOwner.saidNo(URL, r.clock.now);   // the site has no Send to answer: 409 `no send`
  await settled();
  assert.deepEqual(words(r), []);
});

test('a later "Yes", a confirmation or a new press in Chrome takes the place of the owed "No"', async () => {
  for (const [later, left] of [[(owner) => owner.tell(URL, 'a1', 'confirmed'), []], [(owner) => { owner.chromePressed(URL, {session: 'c1', press: 1}); }, []],
    [(owner) => { owner.chromePressed(URL, {session: 'c1', press: 1}); owner.chromeEnded(URL, 'yes'); }, ['answer true']]]) {
    const {r, sendOwner} = await saidNoTooSoon();
    later(sendOwner);
    await settled();
    assert.deepEqual(words(r), left);
    r.site.busy = false;
    await sendOwner.renew();
    assert.notEqual(r.site.sent.ended, 'person_not_sent', 'the old "No" is never told after it');
  }
});

test('a "No" the site keeps refusing is given up after a day, and the log says so', async () => {
  const lines = [], {r, sendOwner} = await saidNoTooSoon({log: (_area, line) => lines.push(line)});
  r.clock.now += 23 * 3600_000;
  await sendOwner.renew();
  assert.deepEqual(words(r), ['answer false']);
  r.clock.now += 2 * 3600_000;
  await sendOwner.renew();
  assert.deepEqual([words(r), lines.filter(line => line.includes('given up')).length], [[], 1]);
});

test('a held "No" is not sent again at every look of Full automation', async () => {
  const {r, sendOwner} = await saidNoTooSoon();
  const told = () => r.site.calls.filter(call => call.do === 'answer').length;
  const look = async after => { r.clock.now += after; assert.equal((await sendOwner.ask(URL, attemptOf({session: 's2'}))).why, 'silent'); };
  for (let i = 0; i < 4; i++) await look(4_000);
  assert.equal(told(), 1);
  await look(5_000);
  await look(4_000);
  assert.equal(told(), 2, 'once more when the quiet spell is over');
});

test('a "No" with no time on it does not stay owed for ever', async () => {
  const r = rig({mode: 'fill'});
  const sendOwner = createSendOwner({settings: () => r.kept, saveSettings: patch => Object.assign(r.kept, patch)}, {site: r.site.call, on: () => true, there: () => false, now: () => r.clock.now, log: () => {}});
  r.site.busy = true;
  sendOwner.saidNo(URL);
  await settled();
  assert.deepEqual(words(r), []);
});

test('Full automation: "that Send may still be out" is a wait too, not a fall to the person\'s own Send for good', async () => {
  const r = rig(), {store, sendOwner} = r.start();
  await r.fill(store, 's1');
  sendOwner.ask = async () => ({ok: false, why: 'sending'});
  const held = await r.auto(store, 's1');
  assert.deepEqual([held.submit, held.reason], [false, 'waiting']);
  assert.equal((await store.read(URL)).mode, 'auto');
});
