// Guard: safety — with the account's copy on, this computer says it is here only while awake, and each Send names its job so one claim holds for it; off, or with a site that knows none of it, a Send goes as before.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {moved} from '../../../lib/account-move.js';
import {jobCode} from '../../../lib/job-code.js';
import {createSendOwner} from '../../../lib/send-owner.js';
import {accountYes} from '../../../lib/store-consent.js';

const URL = 'https://jobs.example.test/one?utm_source=a', KEY = 'https://jobs.example.test/one', JOB = jobCode(URL);
function rig({copy = true, on = true, awake = true, answer = () => ({}), keyOf = async () => KEY} = {}) {
  const kept = {}, calls = [], state = {copy, awake, on};
  const storage = {settings: () => kept, saveSettings: patch => { Object.assign(kept, patch); state.saved?.(patch); }};
  const site = async (_, body) => { calls.push(body); return {ok: true, turn: 7, ...answer(body)}; };
  // The clock stands just past the times the answers below carry: an answer older than a day is given up (#5570).
  const start = (more = {}) => createSendOwner(storage, {site, now: () => 1000, on: () => state.on, there: () => false, copy: () => state.copy, awake: () => state.awake, keyOf, log: () => {}, ...more});
  return {kept, calls, state, start, of: what => calls.filter(body => body.do === what)};
}
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

test('the copy off: nothing new is said or sent', async () => {
  const w = rig({copy: false}), owner = w.start();
  await owner.ask(URL, 'a1'); owner.tell(URL, 'a1', 'confirmed'); await owner.renew(); await settle();
  assert.deepEqual(w.calls.map(body => [body.do, body.urlKey, body.claim]), [['take', undefined, undefined], ['send', undefined, undefined], ['told', undefined, undefined], ['renew', undefined, undefined]]);
});

test('a Send names its job; its claim is kept across a restart, told back with the end, and never overwritten by a repeat', async () => {
  let first = true;
  const w = rig({answer: body => (body.do === 'send' && first ? (first = false, {claim: 'c1'}) : {})});
  await w.start().ask(URL, 'a1');
  assert.equal(w.of('send')[0].urlKey, KEY);
  const again = w.start();   // the app started again
  await again.ask(URL, 'a1');
  again.tell(URL, 'a1', 'confirmed'); await settle();
  assert.deepEqual(w.of('told'), [{do: 'told', job: JOB, attempt: 'a1', ended: 'confirmed', urlKey: KEY, claim: 'c1'}]);
  again.tell(URL, 'a2', 'no_word'); await settle();
  assert.equal(w.of('told')[1].claim, undefined, 'a claim belongs to its attempt');
});

test('it says it is here each minute while awake, never asleep and never without Always on', async () => {
  const w = rig(), owner = w.start();
  await owner.renew();
  w.state.awake = false; await owner.renew();
  assert.equal(w.of('here').length, 1);
  const off = rig({on: false}); await off.start().renew();
  assert.equal(off.of('here').length, 0);
});

test('a job our server took is not sent; a key that cannot be had, or no answer to "here", changes nothing', async () => {
  const taken = rig({answer: body => (body.do === 'send' ? {ok: false, status: 409, error: 'already', sent: {state: 'unknown', ended: 'sent'}} : {})});
  assert.deepEqual(await taken.start().ask(URL, 'a1'), {ok: false, why: 'sent'});
  const blind = rig({keyOf: async () => { throw new Error('engine'); }, answer: body => (body.do === 'here' ? {ok: false, status: 404} : {})}), owner = blind.start();
  await owner.renew();
  assert.equal((await owner.ask(URL, 'a1', {person: true})).ok, true);
  assert.equal(blind.of('send')[0].urlKey, undefined);
});

test('a press in the person\'s own Chrome that is confirmed is reported as theirs, with the job named', async () => {
  const w = rig(), owner = w.start();
  owner.chromePressed(URL, {session: 's1', press: 1}); await settle();
  owner.chromeEnded(URL, 'confirmed'); await settle();
  const last = w.of('told').at(-1);
  assert.deepEqual([last.chrome, last.urlKey, last.ended], [true, KEY, 'confirmed']);
});

test('"Stop and delete" while a claim is open: its end still names the job, so the claim is not left open for good; a new Send names nothing', async () => {
  const w = rig({answer: body => (body.do === 'send' ? {claim: 'c1'} : {})}), owner = w.start();
  await owner.ask(URL, 'a1');
  w.state.copy = false;
  owner.tell(URL, 'a1', 'confirmed'); await settle();
  assert.deepEqual([w.of('told')[0].urlKey, w.of('told')[0].claim], [KEY, 'c1']);
  w.calls.length = 0;
  await owner.ask(URL, 'a2');   // the site would answer "later" for good to a job named without a yes
  assert.equal(w.of('send')[0].urlKey, undefined);
});

test('a key that cannot be had: Full automation waits and looks again; the person\'s own press goes', async () => {
  let works = false;
  const w = rig({keyOf: async () => (works ? KEY : '')}), owner = w.start();
  assert.deepEqual(await owner.ask(URL, 'a1'), {ok: false, why: 'silent'});
  assert.equal(w.of('send').length, 0);
  assert.equal((await owner.ask(URL, 'a1', {person: true})).ok, true);
  works = true;
  assert.equal((await w.start().ask(URL, 'a2')).ok, true);
  assert.equal(w.of('send').at(-1).urlKey, KEY);
});

test('a clock set back an hour does not hold the next Send for an hour', async () => {
  let at = 10_000_000, down = true;
  const kept = {}, storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch)};
  const owner = createSendOwner(storage, {site: async () => (down ? {ok: false} : {ok: true, turn: 7}), on: () => true, there: () => false, copy: () => false, now: () => at, log: () => {}});
  assert.equal((await owner.ask(URL, 'a1')).why, 'silent');
  down = false; at -= 3_600_000;
  assert.equal((await owner.ask(URL, 'a1')).ok, true);
});

test('a confirmation found after the person\'s "No" is still reported, for that attempt, with its job and claim, once', async () => {
  const w = rig({answer: body => (body.do === 'send' ? {claim: 'c1'} : {})}), owner = w.start();
  await owner.ask(URL, 'a1');
  owner.saidNo(URL, 5); await settle();
  const again = w.start();   // also after a restart
  again.lateConfirmed(URL); again.lateConfirmed(URL); await settle();
  assert.deepEqual(w.of('told'), [{do: 'told', job: JOB, attempt: 'a1', ended: 'confirmed', urlKey: KEY, claim: 'c1'}]);
});

test('a press in their own Chrome answered "No" and confirmed later is reported too; a newer Send forgets the old "No"', async () => {
  const w = rig(), owner = w.start();
  owner.chromePressed(URL, {session: 's1', press: 1}); await settle();
  owner.chromeEnded(URL, 'no'); await settle();
  owner.chromeEnded(URL, 'confirmed'); await settle();   // the confirmation page, seen afterwards
  assert.deepEqual([w.of('told').at(-1).ended, w.of('told').at(-1).chrome, w.of('told').at(-1).attempt], ['confirmed', true, w.of('told')[0].attempt]);
  const next = rig(), other = next.start();
  await other.ask(URL, 'a1'); other.saidNo(URL, 5); await other.ask(URL, 'a2'); other.lateConfirmed(URL); await settle();
  assert.equal(next.of('told').length, 0);
});

test('a retry after a lost answer sends the same attempt, and the claim the site gives back is kept', async () => {
  let lost = true;
  const w = rig({answer: body => (body.do !== 'send' ? {} : lost ? (lost = false, {ok: false, status: 0}) : {claim: 'c1'})}), owner = w.start();
  assert.equal((await owner.ask(URL, 'a1', {person: true})).why, 'silent');
  assert.equal((await owner.ask(URL, 'a1', {person: true})).ok, true);
  assert.deepEqual(w.of('send').map(body => body.attempt), ['a1', 'a1']);
  owner.tell(URL, 'a1', 'confirmed'); await settle();
  assert.equal(w.of('told')[0].claim, 'c1');
});

test('"I submitted it" after their own "No" is told, with that attempt, its job and claim, once; a confirmation may still follow', async () => {
  const w = rig({answer: body => (body.do === 'send' ? {claim: 'c1'} : {})}), owner = w.start();
  await owner.ask(URL, 'a1');
  owner.saidNo(URL, 5); await settle();
  owner.chromeEnded(URL, 'yes'); owner.chromeEnded(URL, 'yes'); await settle();
  const yes = w.of('answer').filter(body => body.sent);
  assert.deepEqual(yes.map(({at, ...body}) => body), [{do: 'answer', job: JOB, sent: true, attempt: 'a1', urlKey: KEY, claim: 'c1'}]);
  owner.lateConfirmed(URL); await settle();
  assert.equal(w.of('told').at(-1).ended, 'confirmed');
});

test('"later" and "sending" are not an answer: the word is kept and sent again, and does not hold another job\'s', async () => {
  let not = true;
  const w = rig({answer: body => (body.do !== 'answer' || !not ? {} : body.job === JOB ? {ok: false, status: 409, error: 'sending'} : {ok: false, status: 503, error: 'later'})});
  const owner = w.start(), other = 'https://jobs.example.test/two';
  owner.saidNo(URL, 5); owner.tell(other, 'b1', 'confirmed'); await settle();
  assert.equal(w.of('told').length, 1, 'the other job is not held up');
  assert.deepEqual(w.kept.sendWords.map(word => word.do), ['answer']);
  not = false; await owner.renew(); await settle();
  assert.deepEqual(w.kept.sendWords, []);
  assert.equal(w.of('answer').length, 2);
  not = true; owner.saidNo(other, 6); await settle();
  assert.equal(w.kept.sendWords.length, 1, '503 keeps it');
});

test("another computer pressed and never learned the end: the person's answer here names that attempt", async () => {
  const refused = body => (body.do === 'send' && !body.person ? {ok: false, status: 409, error: 'already', sent: {state: 'unknown', ended: '', attempt: 'theirs', other: true}} : {});
  const no = rig({answer: refused}), a = no.start();
  assert.deepEqual(await a.ask(URL, 'a1'), {ok: false, why: 'sent'});   // "Was it sent?"
  const b = no.start();   // also after a restart
  b.saidNo(URL, 5); await settle();
  assert.deepEqual(no.of('answer'), [{do: 'answer', job: JOB, sent: false, at: 5, attempt: 'theirs', urlKey: KEY}]);
  b.lateConfirmed(URL); await settle(); assert.equal(no.of('told').length, 0, 'their Send is theirs to report');
  const yes = rig({answer: refused}), c = yes.start();
  await c.ask(URL, 'a1'); c.chromeEnded(URL, 'yes'); c.chromeEnded(URL, 'yes'); await settle();
  assert.deepEqual(yes.of('answer').map(({at, ...body}) => body), [{do: 'answer', job: JOB, sent: true, attempt: 'theirs', urlKey: KEY}]);
});

test('a "No" the site cannot take yet is kept, a press says the Send may still be out, and it is told by itself once it can', async () => {
  let young = true;
  const w = rig({answer: body => {
    if (body.do === 'send' && !body.person) return {ok: false, status: 409, error: 'already', sent: {state: 'unknown', ended: '', attempt: 'theirs', other: true}};
    return body.do === 'answer' && young ? {ok: false, status: 409, error: 'sending'} : {};
  }}), owner = w.start();
  await owner.ask(URL, 'a1'); owner.saidNo(URL, 5); await settle();
  assert.deepEqual(await owner.ask(URL, 'a2', {person: true}), {ok: false, why: 'sending'});
  assert.equal(w.kept.sendWords.length, 1);
  young = false; await owner.renew(); await settle();
  assert.deepEqual(w.kept.sendWords, []);
  assert.equal((await owner.ask(URL, 'a2', {person: true})).ok, true);
});

test('after their copy is deleted, or Always on is off, the link goes only with the late word about the Send whose own permit named the job, until the site has it', async () => {
  for (const stop of [w => { w.state.copy = false; w.kept.storeConsent = {yes: null, owed: 5}; }, w => { w.state.on = false; }]) {
    let up = false;
    const w = rig({answer: body => (body.do === 'send' ? {claim: 'c1'} : body.do === 'told' && !up ? {ok: false, status: 503} : {})}), owner = w.start();
    await owner.ask(URL, 'a1'); owner.tell(URL, 'a1', 'no_word'); await settle();   // waits
    stop(w); up = true; w.calls.length = 0;
    await owner.renew(); await settle();
    assert.deepEqual([w.of('told')[0].urlKey, w.kept.sendWords], [KEY, []]);
    owner.tell(URL, 'b2', 'no_word'); await settle();   // another Send of the job: no permit of it named the job
    assert.equal(w.of('told')[1].urlKey, undefined);
  }
});

test('their "No" about that Send still names the job after the deletion; a job whose permit named nothing is never named', async () => {
  const named = rig(), owner = named.start();
  await owner.ask(URL, 'a1');
  named.state.copy = false;
  owner.saidNo(URL, 5); await settle();
  assert.equal(named.of('answer')[0].urlKey, KEY);
  const plain = rig({copy: false}), other = plain.start();
  await other.ask(URL, 'a1'); other.saidNo(URL, 5); other.tell(URL, 'a1', 'no_word'); await settle();
  assert.deepEqual(plain.calls.map(body => body.urlKey).filter(Boolean), []);
});

test('a permit that named the job keeps naming it in what follows, also with the switch off and the answer lost', async () => {
  const w = rig({answer: body => (body.do === 'send' ? {ok: false} : {})}), owner = w.start();
  await owner.ask(URL, 'a1');   // the answer never came: no claim is known here
  w.state.copy = false; w.kept.storeConsent = {yes: {at: 'x'}};
  owner.tell(URL, 'a1', 'no_word'); await settle();
  assert.equal(w.of('told')[0].urlKey, KEY);
});

test("no yes here: the account's is asked right before the Send; silence makes it wait, no yes sends as before", async () => {
  const has = rig({copy: false});
  await has.start({learn: async () => { has.state.copy = true; return 'yes'; }}).ask(URL, 'a1');
  assert.equal(has.of('send')[0].urlKey, KEY);
  const none = rig({copy: false});
  assert.equal((await none.start({learn: async () => 'no'}).ask(URL, 'a1')).ok, true);
  assert.equal(none.of('send')[0].urlKey, undefined);
  for (const learn of [async () => 'silent', async () => { throw new Error('x'); }]) {
    const quiet = rig({copy: false});
    assert.deepEqual(await quiet.start({learn}).ask(URL, 'a1', {person: true}), {ok: false, why: 'silent'});
    assert.deepEqual(quiet.of('send'), []);
  }
  let asked = 0;
  const off = rig({copy: false, on: false});
  await off.start({learn: async () => { asked++; return 'yes'; }}).ask(URL, 'a1');
  assert.equal(asked, 0, 'Always on off here: nothing is asked (a known gap)');
});

test('"No" about another computer\'s Send and then "I submitted it": the later word reaches the site, for that attempt', async () => {
  const w = rig({answer: body => (body.do === 'send' && !body.person ? {ok: false, status: 409, error: 'already', sent: {state: 'unknown', ended: '', attempt: 'theirs', other: true}} : {})}), owner = w.start();
  await owner.ask(URL, 'a1'); owner.saidNo(URL, 5); await settle();
  owner.chromeEnded(URL, 'yes'); owner.chromeEnded(URL, 'yes'); await settle();
  assert.deepEqual(w.of('answer').map(({at, ...body}) => body.sent), [false, true]);
  assert.deepEqual([w.of('answer')[1].attempt, w.of('answer')[1].urlKey], ['theirs', KEY]);
});

test('a press in their own Chrome with no confirmation leaves with the job\'s link, so the account knows it is open', async () => {
  const w = rig(), owner = w.start();
  owner.chromePressed(URL, {session: 's', press: 1}); await settle();
  assert.deepEqual(w.of('told').map(body => [body.ended, body.urlKey, body.chrome]), [['no_word', KEY, undefined]]);
});

test('a press the form refused at once, before the link was found, frees the job: the press and its "No" both name it, in order', async () => {
  let found;
  const w = rig({keyOf: () => new Promise(resolve => { found = resolve; })}), owner = w.start();
  owner.chromePressed(URL, {session: 's', press: 1}); owner.chromeEnded(URL, 'no'); await settle();
  assert.deepEqual(w.calls, [], 'nothing leaves without the link');
  found(KEY); await settle();
  assert.deepEqual(w.calls.map(body => [body.do, body.sent ?? body.ended, body.urlKey]), [['told', 'no_word', KEY], ['answer', false, KEY]]);
});

test('no yes here and our site silent at the press: the word waits, the person is not held up, and it leaves with the link once the site answers', async () => {
  let says = 'silent';
  const w = rig({copy: false}), learn = async () => { if (says === 'yes') w.state.copy = true; return says; };
  const owner = w.start({learn, enabled: () => true});
  owner.chromePressed(URL, {session: 's', press: 1}); await settle();
  assert.deepEqual(w.calls, []);
  says = 'yes'; await owner.renew(); await settle();
  assert.equal(w.of('told')[0].urlKey, KEY);
});

test('store off, or Always on off: a press in Chrome is told as before, or not at all', async () => {
  const off = rig({copy: false});
  off.start({enabled: () => false}).chromePressed(URL, {session: 's', press: 1}); await settle();
  assert.deepEqual(off.of('told').map(body => [body.ended, body.urlKey]), [['no_word', undefined]]);
  const none = rig({on: false});
  none.start().chromePressed(URL, {session: 's', press: 1}); await settle();
  assert.deepEqual(none.calls, []);
});

// The real question about the account's yes, over a site whose consent route is down; the lock route answers.
function down(settings) {
  const w = rig({copy: false}), calls = [];
  Object.assign(w.kept, settings);
  w.storage = {settings: () => w.kept, saveSettings: patch => Object.assign(w.kept, patch), secret: () => 'JPF1.install-0001.tok'};
  const fetcher = async url => { calls.push(new URL(url).pathname); return Response.json({ok: false, error: 'later'}, {status: 503}); };
  w.at = 10_000_000;
  w.owner = createSendOwner(w.storage, {sends: true,   // the full use of the copy, which the app keeps off for now (test/unit/main/send-reads-only.test.js)
    site: async (_, body) => { w.calls.push(body); return {ok: true, turn: 7}; }, on: () => true, there: () => false, copy: () => false,
    learn: from => accountYes(from, {fetcher}), enabled: () => true, keyOf: async () => KEY, now: () => w.at, log: () => {}});
  return {calls: w.calls, owner: w.owner, asked: calls, w};
}
const withStore = async run => {
  process.env.JOBADABRA_SERVER_STORE = '1';
  try { await run(); } finally { delete process.env.JOBADABRA_SERVER_STORE; }
};

test('never anything to do with the store: our records database being down holds no Send, and is not even asked', () => withStore(async () => {
  const t = down({});
  assert.equal((await t.owner.ask(URL, 'a1')).ok, true);
  assert.deepEqual(t.asked, []);
}));

test('an account that could have a yes: the Send waits while our site gives no word about it, and goes after 10 minutes', () => withStore(async () => {
  const t = down({storeConsent: {yes: null, owed: 0, known: true}});
  assert.deepEqual(await t.owner.ask(URL, 'a1'), {ok: false, why: 'silent'});
  t.w.at += 9 * 60_000;
  assert.deepEqual(await t.owner.ask(URL, 'a1', {person: true}), {ok: false, why: 'silent'});
  assert.equal(t.calls.filter(body => body.do === 'send').length, 0);
  t.w.at += 60_000;
  assert.equal((await t.owner.ask(URL, 'a1')).ok, true);
  assert.equal(t.calls.find(body => body.do === 'send').urlKey, undefined);
}));

test('a yes kept here: after the wait only the person\'s own press goes; an automatic Send keeps waiting until our site answers', () => withStore(async () => {
  const t = down({storeConsent: {yes: {version: 1, at: 'then'}, owed: 0}});   // a yes to older words: nothing is named for it
  assert.deepEqual(await t.owner.ask(URL, 'a1'), {ok: false, why: 'silent'});
  t.w.at += 60 * 60_000;
  assert.deepEqual(await t.owner.ask(URL, 'a1'), {ok: false, why: 'silent'});
  assert.equal(t.calls.filter(body => body.do === 'send').length, 0);
  assert.equal((await t.owner.ask(URL, 'a1', {person: true})).ok, true);
}));

test('a press in their own Chrome that waits for the account\'s yes does not hold another job\'s word or press', () => withStore(async () => {
  const t = down({storeConsent: {yes: {version: 1, at: 'then'}, owed: 0}}), other = 'https://jobs.example.test/two';
  t.owner.chromePressed(URL, {session: 's1', press: 1}); await settle();
  t.owner.tell(other, 'b1', 'confirmed'); await settle(); await t.owner.renew(); await settle();
  assert.deepEqual(t.calls.filter(body => body.do === 'told').map(body => body.job), [jobCode(other)]);
  assert.deepEqual(t.w.kept.sendWords.map(word => word.job), [JOB], 'theirs is kept');
}));

// Server applying's reading of item 8 (1 Jan 2027).
test('a "later" for one job\'s word does not stop the words of the others', async () => {
  const w = rig({answer: body => (body.do === 'told' && body.job === JOB ? {ok: false, status: 503, error: 'later'} : {})}), owner = w.start();
  owner.tell(URL, 'a1', 'confirmed'); owner.tell('https://jobs.example.test/two', 'b1', 'confirmed'); await settle();
  assert.deepEqual(w.of('told').map(body => body.attempt), ['a1', 'b1']);
  assert.deepEqual(w.kept.sendWords.map(word => word.attempt), ['a1'], 'and that one is kept');
});

test('a "No" dropped while its turn to leave was being prepared does not leave', async () => {
  const asked = [], w = rig({copy: false}), learn = () => new Promise(resolve => asked.push(resolve));
  const owner = w.start({learn, enabled: () => true});
  owner.chromePressed(URL, {session: 's', press: 1}); owner.chromeEnded(URL, 'no'); await settle();
  asked.shift()('no'); await settle();   // the press's own word has left; the "No" is being prepared
  assert.deepEqual(w.calls.map(body => body.do), ['told']);
  owner.chromePressed(URL, {session: 's', press: 2});   // sent again: the old "No" is dropped
  while (asked.length) { asked.shift()('no'); await settle(); }
  assert.deepEqual(w.of('answer'), []);
});

// The site answers 503 'later' for a person's own press while it cannot read their account (1 Jan 2027). The 10 minutes are only for the question about the copy, never for the Send's own lock.
test('a lock that answers "later" holds the person\'s own press every time, also long after the word on the copy was given up waiting for', async () => {
  for (const down of ['take', 'send']) {
    let clock = 1000;
    const w = rig({copy: false, answer: body => (body.do === down ? {ok: false, status: 503, error: 'later'} : {})});
    const owner = w.start({learn: async () => 'silent', enabled: () => true, now: () => clock});
    for (const after of [0, 11 * 60_000, 24 * 3600_000]) {
      clock = 1000 + after;
      assert.deepEqual(await owner.ask(URL, 'a1', {person: true}), {ok: false, why: 'silent'}, `${down}, ${after}`);
    }
    assert.equal(w.of('send').length, down === 'send' ? 2 : 0, 'asked for a permit once the copy question stopped holding, and refused each time');
  }
});

// Found with everything switched on (1 Jan 2027): a word owed in the instant the send loop had ended but was not yet marked so stayed unsent until something else asked.
test('a word owed just as the last one has left goes too, without waiting for the next look', async () => {
  const w = rig(), owner = w.start();
  w.state.saved = patch => {
    if (!patch.sendWords || patch.sendWords.length || w.state.late) return;
    w.state.late = true;
    queueMicrotask(() => owner.tell('https://jobs.example.test/two', 'b1', 'confirmed'));
  };
  owner.tell(URL, 'a1', 'confirmed'); await settle();
  assert.deepEqual(w.of('told').map(body => body.attempt), ['a1', 'b1']);
});

test('every "No" names the attempt the person was asked about: the saved run\'s, else the last one permitted; also after a press in their own Chrome', async () => {
  const w = rig(), owner = w.start();
  await owner.ask(URL, 'a1');
  owner.saidNo(URL, 5); await settle();
  assert.equal(w.of('answer').at(-1).attempt, 'a1');
  await owner.ask(URL, 'a2');
  owner.saidNo(URL, 6, 'a1'); await settle();   // asked about the older one: the newer is not what they answer for
  assert.equal(w.of('answer').at(-1).attempt, 'a1');
  const theirs = rig(), chrome = theirs.start();
  for (const [how, press] of [['no', 1], ['yes', 2]]) { chrome.chromePressed(URL, {session: 's1', press}); await settle(); chrome.chromeEnded(URL, how); await settle(); assert.equal(theirs.of('answer').at(-1).attempt, theirs.of('told').filter(body => body.ended === 'no_word').at(-1).attempt, how); }
});

// Codex on #5584: confirmed before the job's link was read, the word left without its Chrome mark, and the site claimed nothing.
test('a press in their own Chrome that is confirmed before the job\'s link is read still says it was in Chrome; without a link it says nothing of that', async () => {
  for (const how of ['confirmed', 'yes']) {
    let read;
    const w = rig({keyOf: () => new Promise(done => { read = done; })}), owner = w.start();
    owner.chromePressed(URL, {session: 's1', press: 1}); owner.chromeEnded(URL, how);
    await settle(); read(KEY); await settle(); await settle(); await settle();   // two words leave after it, one behind the other
    const sent = w.of('told').filter(body => body.ended === 'confirmed');
    assert.deepEqual(sent.map(body => [body.chrome, body.urlKey]), [[true, KEY]], how);
  }
  const none = rig({keyOf: async () => ''}), owner = none.start();
  owner.chromePressed(URL, {session: 's1', press: 1}); owner.chromeEnded(URL, 'confirmed'); await settle();
  assert.deepEqual(none.of('told').map(body => [body.ended, body.chrome, body.urlKey]), [['no_word', undefined, undefined], ['confirmed', undefined, undefined]]);
});

// Gitar on #5584: a word can carry its own link after this job's entry was dropped (the oldest go first); its mark stays.
test('a word owed with its own link keeps its Chrome mark when the job\'s entry is gone', async () => {
  const w = rig(), owner = w.start();
  w.kept.sendWords = [{do: 'told', job: JOB, attempt: 'a1', ended: 'confirmed', chrome: true, urlKey: KEY}];
  await owner.renew(); await settle();
  assert.deepEqual(w.of('told').map(body => [body.chrome, body.urlKey]), [[true, KEY]]);
});

// Codex on #5584: the link and the claim belong to the account they were made under.
test('after a move to another account an owed word goes without the job\'s link, claim or mark, and no link is kept', async () => {
  const w = rig(), owner = w.start();
  Object.assign(w.kept, {hostedSearch: {on: true}, sendKeys: {[JOB]: {urlKey: KEY, named: 'a1', claim: 'c1', attempt: 'a1'}}, sendWords: [{do: 'told', job: JOB, attempt: 'a1', ended: 'confirmed', chrome: true, urlKey: KEY, claim: 'c1'}]});
  moved({settings: () => w.kept, saveSettings: patch => Object.assign(w.kept, patch)});
  assert.deepEqual(w.kept.sendKeys, {[JOB]: {attempt: 'a1'}});
  await owner.renew(); await settle();
  assert.deepEqual(w.of('told'), [{do: 'told', job: JOB, attempt: 'a1', ended: 'confirmed'}]);
});

// A computer our site refuses for good must not hold its person's Sends for ever, nor leave Full automation waiting with nothing said.
test('refused for good: the person\'s Send goes after 10 minutes, and Full automation hands the form to them', async () => {
  for (const had of [false, true]) {
    const w = rig({copy: false});
    let at = 10_000_000;
    const owner = w.start({learn: async () => 'refused', had: () => had, enabled: () => true, now: () => at});
    assert.deepEqual(await owner.ask(URL, 'a1'), {ok: false, why: 'silent'});
    at += 11 * 60_000;
    assert.deepEqual(await owner.ask(URL, 'a1'), {ok: false, why: 'person'}, `had a yes: ${had}`);
    assert.equal((await owner.ask(URL, 'a1', {person: true})).ok, true);
    assert.equal(w.of('send').length, 1);
  }
});
