// The triage reader's queue: one read out at a time, a report only for the active one, no clock waited (lib/triage-reader.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createTriageReader, logAddress} from '../../../lib/triage-reader.js';

const clock = () => { const timers = []; return {timers, set: fn => { timers.push(fn); return timers.length - 1; }, clear: id => { timers[id] = null; }, fire: () => timers.forEach(fn => fn && fn())}; };
const reader = (extra = {}) => { let n = 0; return createTriageReader({uuid: () => `id${++n}0000000`, ...extra}); };

test('a queued read is handed to the extension once and answered with the mode table flags', async () => {
  const r = reader(), pending = r.read('https://jobs.example/a');
  const taken = r.take();
  assert.equal(taken.url, 'https://jobs.example/a');
  assert.equal(r.take(), null, 'only one read is out at a time');
  assert.equal(r.report(taken.id, {botCheck: false, loginWall: false, accountCreation: false}), true);
  assert.deepEqual(await pending, {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null});
  assert.equal(r.busy(), false);
});

test('a login wall and a captcha come through as flags', async () => {
  const r = reader(), pending = r.read('https://jobs.example/b');
  r.report(r.take().id, {botCheck: true, loginWall: true});
  const read = await pending;
  assert.deepEqual([read.captcha, read.login, read.accountCreation], [true, true, null], 'a flag nobody gave stays unknown');
});

test('a page that never became a form reads as "could not read", with the reason the extension gave, or the plain one', async () => {
  const r = reader(), pending = r.read('https://jobs.example/c');
  r.report(r.take().id, {unreadable: true});
  assert.deepEqual(await pending, {unreadable: true, why: 'unreadable'});
  const gone = [[404, 404], [410, 410], [200, undefined], ['404; x', undefined], [undefined, undefined]];
  for (const [at, [said, kept]] of gone.entries()) {
    const read = r.read(`https://jobs.example/gone${at}`);
    r.report(r.take().id, {unreadable: true, why: 'posting_gone', answered: said});
    assert.deepEqual(await read, {unreadable: true, why: 'posting_gone', ...(kept ? {answered: kept} : {})}, 'only the two answers that mean gone come through');
  }
  const framed = r.read('https://jobs.example/c2');
  r.report(r.take().id, {unreadable: true, why: 'frame'});
  assert.deepEqual(await framed, {unreadable: true, why: 'frame'});
});

test('a report for an id that is not the active read is refused', async () => {
  const r = reader(), pending = r.read('https://jobs.example/d');
  assert.equal(r.report('nope', {botCheck: false}), false, 'nothing is out yet');
  const {id} = r.take();
  assert.equal(r.report('nope', {botCheck: false}), false);
  assert.equal(r.report(id, {botCheck: false, loginWall: false, accountCreation: false}), true);
  assert.equal(r.report(id, {botCheck: true}), false, 'a second report for the same read is refused');
  await pending;
});

test('a read with no report resolves "could not read: timeout" when its time is up, and the next read can go (a Cancel is still null)', async () => {
  const time = clock(), r = reader({set: time.set, clear: time.clear});
  const first = r.read('https://jobs.example/e'); r.take();
  const second = r.read('https://jobs.example/f');
  assert.equal(r.take(), null, 'the first read is still out');
  time.timers[0]();
  assert.deepEqual(await first, {unreadable: true, why: 'timeout'});
  assert.equal(r.take().url, 'https://jobs.example/f');
  r.cancelAll();
  assert.equal(await second, null);
});

test('Cancel ends every queued and active read with null', async () => {
  const r = reader(), a = r.read('https://jobs.example/g'), b = r.read('https://jobs.example/h');
  r.take();
  assert.equal(r.cancelAll(), 2);
  assert.deepEqual(await Promise.all([a, b]), [null, null]);
  assert.equal(r.busy(), false);
  assert.equal(r.take(), null);
});

test('a read ended without a report (Cancel, a timeout) is handed back once, to close its page; a reported or never-started read is not', async () => {
  const time = clock(), r = reader({set: time.set, clear: time.clear});
  const out = r.read('https://jobs.example/i'), waiting = r.read('https://jobs.example/j'), taken = r.take();
  r.cancelAll();
  await Promise.all([out, waiting]);
  assert.deepEqual(r.takeEnded(), [taken.id], 'only the read the extension holds has a page to close');
  assert.deepEqual(r.takeEnded(), [], 'each is returned once');
  const timed = r.read('https://jobs.example/k'), deadline = time.timers.length - 1, {id} = r.take();
  time.timers[deadline]();
  assert.deepEqual(await timed, {unreadable: true, why: 'timeout'});
  assert.deepEqual(r.takeEnded(), [id], 'a timeout leaves its page open too');
  const answered = r.read('https://jobs.example/l'), next = r.take();
  r.report(next.id, {botCheck: false, loginWall: false, accountCreation: false});
  await answered;
  assert.deepEqual(r.takeEnded(), [], 'a reported read already closed its own tab');
});

for (const [value, expected] of [[true, true], [false, false], [undefined, null], ['true', null]]) test(`read facts ${value} reach the mode table safely`, async () => {
  const r = reader(), pending = r.read('https://jobs.example/facts');
  r.report(r.take().id, {botCheck: false, loginWall: false, accountCreation: false, allFactsSaved: value});
  assert.equal((await pending).allFactsSaved, expected);
});

test('the read deadline allows the judge and answer plan, without waiting on a clock', async () => {
  let deadline;
  const r = reader({set: (_fn, ms) => { deadline = ms; }, clear: () => {}}), pending = r.read('https://jobs.example/slow');
  assert.equal(deadline, 150000);
  r.cancelAll();
  await pending;
});

// #3519: ten reads took about ten minutes and nothing said which step cost it; each read now says where its time went, and the Jobs dialog hears each step.
const ticking = () => { let t = 1000; return {now: () => t, at: ms => { t = ms; }}; };

test('a read says where its time went: queue, open, judge, plan, and the dialog hears each step as it starts', async () => {
  const clock = ticking(), steps = [], done = [];
  const r = reader({now: clock.now, onStep: step => steps.push(step), onDone: summary => done.push(summary)});
  const pending = r.read('https://jobs.example/t1');
  clock.at(3000);   // 2 s waiting for the browser
  const {id} = r.take();
  clock.at(11000);  // 8 s to open the page and see a form
  assert.equal(r.step(id, 'judging'), true);
  clock.at(60000);  // 49 s of AI judgment
  assert.equal(r.step(id, 'planning'), true);
  clock.at(75000);  // 15 s matching the saved answers
  r.report(id, {botCheck: false, loginWall: false, accountCreation: false, allFactsSaved: true});
  await pending;
  assert.deepEqual(steps.map(item => item.step), ['opening', 'judging', 'planning']);
  assert.deepEqual(done, [{url: 'https://jobs.example/t1', outcome: 'read', last: 'planning', totalMs: 74000, queueMs: 2000, openMs: 8000, judgeMs: 49000, planMs: 15000, quietMs: 15000}]);
});

test('a read that never reached a step, or was cut short, says so and counts only the steps it started', async () => {
  const clock = ticking(), done = [];
  const r = reader({now: clock.now, onDone: summary => done.push(summary)});
  const queued = r.read('https://jobs.example/t2');
  clock.at(5000);
  r.cancelAll();
  assert.equal(await queued, null);
  const out = r.read('https://jobs.example/t3');
  clock.at(6000);
  const {id} = r.take();
  clock.at(9000);
  r.step(id, 'judging');
  clock.at(20000);
  r.cancelAll();
  await out;
  assert.deepEqual(done.map(item => [item.outcome, item.queueMs, item.openMs, item.judgeMs, item.planMs]), [['cancelled-before-start', 4000, 0, 0, 0], ['ended-without-report', 1000, 3000, 11000, 0]]);
});

test('a step is accepted once, only for the active read and only if it is a reported step; a failing listener never loses a read', async () => {
  const r = reader({onStep: () => { throw new Error('listener broke'); }, onDone: () => { throw new Error('listener broke'); }});
  const pending = r.read('https://jobs.example/t4');
  const {id} = r.take();
  assert.equal(r.step('nope', 'judging'), false);
  assert.equal(r.step(id, 'opening'), false, 'the app marks opening itself');
  assert.equal(r.step(id, 'dancing'), false);
  assert.equal(r.step(id, 'judging'), true);
  assert.equal(r.step(id, 'judging'), false, 'a repeat is not a new step');
  r.report(id, {botCheck: false, loginWall: false, accountCreation: false});
  assert.ok(await pending);
});

test('a lost judging report never makes two steps count the same time, and the address in the summary keeps no query value', async () => {
  const clock = ticking(), done = [];
  const r = reader({now: clock.now, onDone: summary => done.push(summary)});
  const pending = r.read('https://jobs.example/t5?utm=tracking#frag');
  clock.at(1000);
  const {id} = r.take();
  clock.at(4000);
  r.step(id, 'planning');   // the judging report was lost
  clock.at(9000);
  r.report(id, {botCheck: false, loginWall: false, accountCreation: false});
  await pending;
  assert.deepEqual(done, [{url: 'https://jobs.example/t5?utm=…', outcome: 'read', last: 'planning', totalMs: 8000, queueMs: 0, openMs: 3000, judgeMs: 0, planMs: 5000, quietMs: 5000}]);
});

test('the light look\'s verdict reaches the window as the mode table flags, and a look that could not see the form reads as nothing', async () => {
  const r = reader(), simple = r.read('https://jobs.example/simple');
  r.report(r.take().id, {look: {role: 'form', fields: 5, files: 1, frames: 0}, simple: true, why: ''});
  assert.deepEqual(await simple, {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null, simple: true, why: ''});
  const gated = r.read('https://jobs.example/gated');
  r.report(r.take().id, {look: {role: 'account', fields: 2, files: 0, frames: 0}, simple: false, why: 'login'});
  assert.equal((await gated).login, true);
  const framed = r.read('https://jobs.example/frame');
  r.report(r.take().id, {unreadable: true, why: 'frame', look: {role: 'form', fields: 0, files: 0, frames: 1}});
  assert.deepEqual(await framed, {unreadable: true, why: 'frame'});
});

// 8 Nov 2026 (owner: "still slow, still almost no live updates"): 4 of 4 reads on the owner's run sat out the whole 150 s after their Apply press, and nothing said where.
const timersOf = () => { const timers = []; return {timers, set: (fn, ms) => { timers.push({fn, ms}); return timers.length - 1; }, clear: id => { if (timers[id]) timers[id].fn = null; }, live: ms => timers.filter(item => item.fn && item.ms === ms)}; };

test('the light look\'s steps reach the dialog in order, and the look of the page Apply brought is its own step', async () => {
  const steps = [], r = reader({onStep: step => steps.push(step.step)}), pending = r.read('https://jobs.example/posting');
  const {id} = r.take();
  assert.equal(r.step(id, 'looking'), true);
  assert.equal(r.step(id, 'pressing'), true);
  assert.equal(r.step(id, 'looking'), true, 'the page Apply brought is looked at too');
  assert.equal(r.step(id, 'looking'), false, 'a third look is not a new step');
  assert.equal(r.step(id, 'landed'), false, 'only the app names the landed page');
  r.report(id, {look: {role: 'form', fields: 3, files: 0, frames: 0}, simple: true, why: ''});
  await pending;
  assert.deepEqual(steps, ['opening', 'looking', 'pressing', 'landed']);
});

for (const [steps, why, last] of [[['looking'], 'timeout', 'looking'], [['looking', 'pressing'], 'afterApply', 'pressing'], [['looking', 'pressing', 'looking'], 'afterApply', 'landed']]) {
  test(`a read quiet for 30 s after "${last}" ends at once as "${why}", names the step, and closes its page`, async () => {
    const time = timersOf(), done = [], r = reader({set: time.set, clear: time.clear, onDone: summary => done.push(summary)});
    const pending = r.read('https://jobs.example/quiet'), {id} = r.take();
    for (const step of steps) r.step(id, step);
    const quiet = time.live(30000);
    assert.equal(quiet.length, 1, 'one quiet guard at a time: each step restarts it');
    quiet[0].fn();
    assert.deepEqual(await pending, {unreadable: true, why});
    assert.equal(done[0].last, last);
    assert.equal(done[0].outcome, 'ended-without-report');
    assert.deepEqual(r.takeEnded(), [id], 'its page is closed');
    assert.equal(time.live(150000).length, 0, 'the whole deadline is cleared with it');
  });
}

test('the judge of an older extension is never cut by the quiet guard: from judging on only the whole deadline holds', async () => {
  const time = timersOf(), r = reader({set: time.set, clear: time.clear}), pending = r.read('https://jobs.example/judged'), {id} = r.take();
  r.step(id, 'judging');
  assert.equal(time.live(30000).length, 0);
  assert.equal(time.live(150000).length, 1);
  r.cancelAll();
  assert.equal(await pending, null);
});

test('a read still waiting for the browser has no quiet guard: the queue is held only by the whole deadline', async () => {
  const time = timersOf(), r = reader({set: time.set, clear: time.clear});
  const first = r.read('https://jobs.example/out'), second = r.read('https://jobs.example/queued');
  r.take();
  assert.equal(time.live(30000).length, 1, 'only the read that is out');
  r.cancelAll();
  await Promise.all([first, second]);
});

test('a step heard again (a redirect, a second look) is progress: the quiet guard starts over without a new step', async () => {
  const time = timersOf(), steps = [], r = reader({set: time.set, clear: time.clear, onStep: step => steps.push(step.step)});
  const pending = r.read('https://jobs.example/hops'), {id} = r.take();
  r.step(id, 'looking');
  const first = time.live(30000)[0];
  assert.equal(r.step(id, 'looking'), false, 'not a new step');
  assert.equal(first.fn, null, 'the earlier quiet guard is gone');
  assert.equal(time.live(30000).length, 1, 'a fresh one runs');
  assert.deepEqual(steps, ['opening', 'looking']);
  r.cancelAll();
  await pending;
});

// Why (10 Nov 2026, night burn-in 42721065574 and its /code-review): the extension took a queued read only on its 30 s report; the reader now says when one can go, including the
// read queued while another was out, which a wake at queue time alone left to the report.
test('the reader says when a queued read can be handed out: queued while none is out, or the one out ended with another queued; never while one is out', async () => {
  const t = clock(), r = reader({set: t.set, clear: t.clear}), taken = [];
  r.onReady(() => taken.push(r.take()));   // what the woken extension does: it takes the read
  const urls = () => taken.map(read => read?.url ?? 'nothing');
  const first = r.read('https://jobs.example/ready-1');
  assert.deepEqual(urls(), ['https://jobs.example/ready-1'], 'queued while idle: told at once');
  const second = r.read('https://jobs.example/ready-2');
  assert.deepEqual(urls(), ['https://jobs.example/ready-1'], 'queued while one is out: not told yet');
  r.report(taken[0].id, {simple: true});
  assert.deepEqual(urls(), ['https://jobs.example/ready-1', 'https://jobs.example/ready-2'], 'the one out ended: the queued one is told');
  await first;
  t.fire();   // the second read's timers fire: the reader ends it, and with nothing queued says nothing
  assert.equal((await second)?.unreadable, true);
  assert.equal(taken.length, 2, 'nothing queued: nothing to tell');
});

test('Cancel (or the app quitting) with reads queued wakes nothing: every read ends and none is left to hand out (Gitar on #3650)', async () => {
  const t = clock(), r = reader({set: t.set, clear: t.clear});
  let wakes = 0;
  r.onReady(() => { wakes += 1; });
  const reads = [r.read('https://jobs.example/cancel-a')];
  r.take();   // one read is out; three more queue behind it
  reads.push(...['b', 'c', 'd'].map(name => r.read(`https://jobs.example/cancel-${name}`)));
  assert.equal(wakes, 1, 'the first read, queued while none was out');
  assert.equal(r.cancelAll(), 4);
  assert.equal(wakes, 1, 'no wake per cancelled read');
  assert.deepEqual(await Promise.all(reads), [null, null, null, null]);
  assert.equal(r.busy(), false);
});

// Why (13 Dec 2026, live check of 10 real jobs on a busy Mac): 3 reads ended after 30 s on "opening" though their sites answer in about a second. The limit counted from the hand-out, and a
// read whose tab came late was called "Couldn't read". A 4th ended while the app itself was still working on that read's page-kind question (34 s).
test('a read that never got its page goes out once more, under a new name and behind the reads already queued; only then is it "could not read", and it says the page never opened', async () => {
  const time = timersOf(), steps = [], done = [], r = reader({set: time.set, clear: time.clear, onStep: step => steps.push(step.step), onDone: summary => done.push(summary)});
  const slow = r.read('https://jobs.example/slow-tab'), other = r.read('https://jobs.example/other'), first = r.take();
  time.live(30000)[0].fn();
  assert.deepEqual(r.takeEnded(), [first.id], 'the first try\'s window is closed');
  assert.equal(done.length, 0, 'not answered yet');
  const second = r.take();
  assert.equal(second.url, 'https://jobs.example/other', 'the job that waits goes first');
  r.report(second.id, {simple: true, why: ''});
  await other;
  const again = r.take();
  assert.equal(again.url, 'https://jobs.example/slow-tab');
  assert.notEqual(again.id, first.id, 'the extension knows the first name as a closed tab');
  assert.equal(r.report(first.id, {simple: true, why: ''}), false, 'a late answer of the first try is not this one\'s');
  time.live(30000)[0].fn();
  assert.deepEqual(await slow, {unreadable: true, why: 'unreadable', opened: false});
  assert.equal(r.take(), null, 'one retry, never a third try');
  assert.equal(done.at(-1).retried, true);
  assert.deepEqual(steps.filter(step => step === 'again'), ['again']);
});

test('the second try reads the job as any other', async () => {
  const time = timersOf(), r = reader({set: time.set, clear: time.clear}), pending = r.read('https://jobs.example/second');
  r.take(); time.live(30000)[0].fn();
  const {id} = r.take();
  assert.equal(r.step(id, 'opened'), true);
  assert.equal(r.step(id, 'looking'), true);
  r.report(id, {simple: true, why: ''});
  assert.equal((await pending).simple, true);
});

test('the opened tab is its own step with its own 30 s; a tab whose page never came is tried once more too', async () => {
  const time = timersOf(), r = reader({set: time.set, clear: time.clear}), pending = r.read('https://jobs.example/blank');
  const {id} = r.take(), before = time.live(30000)[0];
  assert.equal(r.step(id, 'opened'), true);
  assert.equal(before.fn, null, 'the page\'s 30 s start when its tab is there');
  time.live(30000)[0].fn();
  assert.equal(r.take()?.url, 'https://jobs.example/blank');
  r.cancelAll();
  assert.equal(await pending, null, 'Stop ends the second try too');
  assert.equal(r.busy(), false);
});

test('Stop ends a read that waits for its second try, and the whole 150 s hold over both tries', async () => {
  const time = timersOf(), r = reader({set: time.set, clear: time.clear});
  const stopped = r.read('https://jobs.example/stopped');
  r.take(); time.live(30000)[0].fn();
  r.cancelAll();
  assert.equal(await stopped, null);
  assert.equal(r.take(), null, 'nothing goes out after Stop');
  const late = r.read('https://jobs.example/late');
  r.take(); time.live(30000)[0].fn(); r.take();
  assert.equal(time.live(150000).length, 1, 'no second deadline');
  time.live(150000)[0].fn();
  assert.deepEqual(await late, {unreadable: true, why: 'timeout'});
  assert.equal(r.busy(), false);
});

test('a window the extension could not open is tried once more, then said as a page that never opened', async () => {
  const r = reader(), pending = r.read('https://jobs.example/no-window');
  assert.equal(r.report(r.take().id, {unreadable: true, opened: false}), true);
  assert.equal(r.report(r.take().id, {unreadable: true, opened: false}), true);
  assert.deepEqual(await pending, {unreadable: true, why: 'unreadable', opened: false});
});

test('a read is not quiet while the app itself works on its question; its 30 s count again from there, and the 150 s stay', async () => {
  let working = true;
  const time = timersOf(), r = reader({set: time.set, clear: time.clear, answering: () => working}), pending = r.read('https://jobs.example/slow-ai'), {id} = r.take();
  r.step(id, 'looking');
  time.live(30000)[0].fn();
  assert.equal(r.holds(id), true, 'still read: the app owes it an answer');
  assert.equal(time.live(30000).filter(item => item.fn).length >= 1, true, 'looked at again in 30 s');
  assert.equal(time.live(150000).length, 1);
  working = false;
  time.live(30000).at(-1).fn();
  assert.deepEqual(await pending, {unreadable: true, why: 'timeout'});
  assert.equal(r.holds(id), false);
});

test('an app busy with another question does not keep a page that never opened waiting', async () => {
  const time = timersOf(), r = reader({set: time.set, clear: time.clear, answering: () => true}), pending = r.read('https://jobs.example/busy-app'), {id} = r.take();
  time.live(30000)[0].fn();
  assert.equal(r.holds(id), false);
  r.cancelAll();
  await pending;
});

// Why (17 Dec 2026): a job addressed by its query ("/?gh_jid=…") was logged as the careers home page.
test('the log keeps a query\'s names, never their values, so a job addressed by its query is not read as the home page', () => {
  assert.equal(logAddress('https://careers.example.com/?gh_jid=5058122101&utm_source=x#top'), 'https://careers.example.com/?gh_jid=…&utm_source=…');
  assert.equal(logAddress('https://jobs.example.com/acme/7'), 'https://jobs.example.com/acme/7');
  assert.equal(logAddress('not a url?token=secret'), 'not a url');
});
