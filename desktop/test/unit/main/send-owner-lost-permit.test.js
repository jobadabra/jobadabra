// Guard: safety — a permit whose answer was lost must not leave the job unsendable for good, and saying so to the site must free only an attempt this computer never pressed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createSendOwner} from '../../../lib/send-owner.js';

const URL = 'https://jobs.example.test/one';

// The site's lock for one job, as jobadabra-web api/ready-lock.js answers it: one row, its attempt and how that ended.
function rig({copy = false} = {}) {
  const kept = {}, calls = [], site = {row: null, down: false, lose: false, deaf: false, on: true, turned: false, wait: null};
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch)};
  const open = () => ['not_taken', 'person_not_sent'].includes(site.row.ended);
  const routes = {
    take: () => ({ok: true, turn: 1}),
    send: body => {
      const {row} = site;
      if (!row || (row.attempt === body.attempt && row.ended === 'not_taken') || (row.attempt !== body.attempt && body.person && open())) site.row = {attempt: body.attempt, ended: ''};
      return site.row.attempt === body.attempt && !site.row.ended ? {ok: true} : {ok: false, status: 409, error: 'already', sent: {state: 'unknown', ended: site.row.ended}};
    },
    told: body => {
      if (!site.row || (site.row.attempt !== body.attempt && open())) site.row = {attempt: body.attempt, ended: body.ended};
      else if (site.row.attempt === body.attempt && !site.row.ended) site.row.ended = body.ended;
      return {ok: true};
    },
    answer: body => {
      if (!body.sent && body.attempt && site.row && body.attempt !== site.row.attempt) return {ok: false, status: 409, error: 'settled'};
      if (site.row) site.row.ended = body.sent ? 'person_sent' : 'person_not_sent';
      return {ok: true};
    },
  };
  const say = async (_, body) => {
    calls.push(body);
    if (site.down || (site.deaf && body.do === 'told')) return {ok: false};
    if (body.do === 'send' && site.turned) return {ok: false, status: 409, error: 'old_turn'};
    if (body.do === 'send' && site.wait) await site.wait;
    const got = routes[body.do]?.(body) || {ok: true};
    if (site.lose && body.do === 'send') return {ok: false};   // it reached the site; the answer did not come back
    return got;
  };
  const start = () => createSendOwner(storage, {site: say, now: () => 1000, on: () => site.on, there: () => false, copy: () => copy, enabled: () => copy, learn: async () => 'no', awake: () => true,
    keyOf: async () => URL, log: () => {}});
  return {kept, calls, site, start};
}
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

// Attempt A ends "not sent", the permit for C reaches the site and its answer is lost, and the application is started again: attempt D.
async function lostPermit(w) {
  const owner = w.start();
  assert.equal((await owner.ask(URL, 'A', {person: true})).ok, true);
  owner.tell(URL, 'A', 'no_word'); await settle();
  owner.saidNo(URL, 1000, 'A'); await settle();
  w.site.lose = true;
  assert.deepEqual(await owner.ask(URL, 'C', {person: true}), {ok: false, why: 'silent'});
  w.site.lose = false;
  assert.equal(w.site.row.attempt, 'C');
}

for (const copy of [false, true]) {
  test(`a lost permit answer and the application started again: the person's Send still goes (copy ${copy ? 'on' : 'off'})`, async () => {
    const w = rig({copy});
    await lostPermit(w);
    const again = w.start();   // also after a restart of the app
    assert.deepEqual(await again.ask(URL, 'D', {person: true}), {ok: true, attempt: 'D'});
    assert.deepEqual(w.calls.filter(body => body.do === 'told' && body.ended === 'not_taken').map(body => body.attempt), ['C'], 'only the attempt that was never pressed, by its name');
    assert.equal(w.site.row.attempt, 'D');
  });
}

test('Full automation does not send after a lost permit; the person\'s own press then does', async () => {
  const w = rig();
  await lostPermit(w);
  const owner = w.start();
  assert.deepEqual(await owner.ask(URL, 'D'), {ok: false, why: 'person'});
  assert.equal((await owner.ask(URL, 'D', {person: true})).ok, true);
});

test('the site does not hear that C was never pressed: the Send waits, and the next press says it again', async () => {
  const w = rig();
  await lostPermit(w);
  const owner = w.start();
  w.site.deaf = true;
  assert.deepEqual(await owner.ask(URL, 'D', {person: true}), {ok: false, why: 'silent'});
  w.site.deaf = false;
  assert.equal((await owner.ask(URL, 'D', {person: true})).ok, true);
});

test('an attempt that was permitted, so may have been pressed, is never called not taken', async () => {
  const w = rig(), owner = w.start();
  w.site.lose = true;
  await owner.ask(URL, 'A', {person: true});
  w.site.lose = false;
  assert.equal((await owner.ask(URL, 'A', {person: true})).ok, true);   // the same attempt, permitted on the second look: it is pressed now
  owner.tell(URL, 'A', 'no_word'); await settle();
  assert.deepEqual(await owner.ask(URL, 'D', {person: true}), {ok: false, why: 'sent'});
  assert.equal(w.calls.filter(body => body.ended === 'not_taken').length, 0);
});

for (const copy of [false, true]) {
  test(`a Send in their own Chrome, still open, while a lost permit holds the job: the app sends nothing, also after a restart (copy ${copy ? 'on' : 'off'})`, async () => {
    const w = rig({copy});
    await lostPermit(w);
    w.start().chromePressed(URL, {session: 'c1', press: 5}); await settle();
    const restarted = w.start();
    assert.equal((await restarted.ask(URL, 'D', {person: true})).ok, false);
    assert.equal((await restarted.ask(URL, 'D')).ok, false);
    assert.equal(w.calls.filter(body => body.ended === 'not_taken').length, 0);
    restarted.chromeEnded(URL, 'no'); await settle();   // "It was not sent"
    assert.equal((await restarted.ask(URL, 'D', {person: true})).ok, true);
  });
}

test('a press in their own Chrome after Always on was turned off is still noted while a permit is unanswered', async () => {
  const w = rig();
  await lostPermit(w);
  w.site.on = false;
  w.start().chromePressed(URL, {session: 'c1', press: 5}); await settle();
  w.site.on = true;
  assert.equal((await w.start().ask(URL, 'D', {person: true})).ok, false);
});

// The order a second Send depends on: noted before the request leaves, gone only when the permit is here, before anything is pressed.
test('an attempt is noted before its request leaves and is gone when its permit is handed back', async () => {
  const w = rig(), owner = w.start(), asked = () => Object.values(w.kept.sendKeys || {})[0]?.asked || [];
  let answer;
  w.site.wait = new Promise(done => { answer = done; });
  const permit = owner.ask(URL, 'A', {person: true});
  await settle();
  assert.deepEqual(asked(), ['A']);
  answer();
  assert.equal((await permit).ok, true);
  assert.deepEqual(asked(), []);
});

test('two Sends of one job at once: the one being permitted is never called not taken', async () => {
  const w = rig();
  await lostPermit(w);
  const owner = w.start();
  let answer;
  w.site.wait = new Promise(done => { answer = done; });
  const first = owner.ask(URL, 'E', {person: true});
  await settle();
  const second = owner.ask(URL, 'F', {person: true});
  await settle();
  answer();
  await Promise.all([first, second]);
  const told = w.calls.filter(body => body.ended === 'not_taken').map(body => body.attempt);
  assert.equal((await first).ok, true);
  assert.equal((await second).ok, false);
  assert.equal(told.includes('E'), false, JSON.stringify(told));
});

test('a refusal of the turn says nothing about the attempt: a lost one stays noted', async () => {
  const w = rig();
  await lostPermit(w);
  const owner = w.start();
  w.site.turned = true;
  assert.deepEqual(await owner.ask(URL, 'C', {person: true}), {ok: false, why: 'server'});
  w.site.turned = false;
  assert.equal((await owner.ask(URL, 'D', {person: true})).ok, true);
});
