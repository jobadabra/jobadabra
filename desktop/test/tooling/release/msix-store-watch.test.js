// Guard: release — without it a Store version Microsoft accepted is announced twice or never, or a refused version is submitted again by itself (tools/msix-store-watch.mjs; owner, 5 Nov 2026).
// Owner: "when Microsoft accepts a new release version, I'd like to get a message on telegram", (5 Nov 2026). Since 24 Dec 2026 (owner: "As soon as the last is accepted … No waiting for Monday") an acceptance says what goes next and asks for the pick (pick=1); the watcher itself still submits nothing. GitHub tags, msstore's text and Telegram are fakes.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {broken, decide, github, recovered, messageOf, nextLine, reasonOf, tell} from '../../../../tools/msix-store-watch.mjs';

// What `msstore submission status` printed in runs 41463009597 (Pending) and 41642087630 (Last Published), ANSI colours kept.
const PENDING = 'Retrieving submission status\nFound \x1b[38;5;2mPending Submission\x1b[0m.\nSubmission Status = \x1b[38;5;2mCertification\x1b[0m\n';
const PUBLISHED = 'Could not find a Pending Submission, but found the \x1b[38;5;2mLast Published Submission\x1b[0m.\nSubmission Status = \x1b[38;5;2mPublished\x1b[0m\n';

test('the status text is a verdict: published is live, a Failed or Canceled state is a refusal, the rest waits, a missing line is unknown', () => {
  assert.equal(decide(PENDING).verdict, 'waiting');
  assert.equal(decide(PUBLISHED).verdict, 'live');
  assert.equal(decide('Submission Status = CertificationFailed').verdict, 'failed');
  assert.equal(decide('Submission Status = Canceled').verdict, 'failed');
  assert.equal(decide('Submission Status = PendingPublication').verdict, 'waiting');
  assert.equal(decide('Ops, something does not seem to be right!').verdict, 'unknown', 'a sign-in error is never read as a verdict');
});

test('a refusal carries Microsoft\'s reason in words, and says so plainly when the API gave none', () => {
  const json = JSON.stringify({statusDetails: {errors: [{code: 'Error', details: 'The package declares a capability you did not justify.'}], certificationReports: [{reportUrl: 'https://r/1'}]}});
  assert.match(reasonOf(`Retrieving\n${json}\n`, 'CertificationFailed'), /capability you did not justify.*report https:\/\/r\/1/);
  assert.match(reasonOf('no json here', 'CertificationFailed'), /gave no reason.*CertificationFailed.*Partner Center/);
});

// A fake repo: its tags, the workflows it was asked to start (must stay none), and Telegram (`down` = it refuses).
function world({submitted = ['0.8.86'], announced = [], followed = [], down = false} = {}) {
  const tags = new Set([...submitted.map(v => `msstore-submitted-${v}`), ...announced.map(v => `msstore-announced-${v}`), ...followed.map(v => `msstore-followed-${v}`)]);
  const dispatched = [], messages = [];
  const gh = {
    tags: async prefix => [...tags].filter(t => t.startsWith(prefix)).map(t => t.slice(prefix.length)),
    claim: async name => { if (tags.has(name)) return false; tags.add(name); return true; },
    release: async name => { tags.delete(name); },
    dispatch: async tag => { dispatched.push(tag); },   // the watcher must never call it: the weekly run is the one submit
  };
  const sender = async text => { if (down) return 'ci-alert: not sent (Telegram 502)'; messages.push(text); return 'ci-alert: sent'; };
  return {gh, sender, tags, dispatched, messages, env: (verdict, version = '0.8.86', next = {}) => ({VERSION: version, VERDICT: verdict, REASON: 'bad capability', GITHUB_REPOSITORY: 'jobadabra/jobadabra', GITHUB_RUN_ID: '9', ...next})};
}

// Why-changed: an acceptance asked for nothing (7 Nov 2026, "Weekly, a fixed day") — owner, 24 Dec 2026: "As soon as the last is accepted … No waiting for Monday."
test('accepted: one "live" message that says what goes next, one ask for the pick, nothing submitted here; a second hour changes nothing', async () => {
  const w = world();
  const lines = await tell(w.env('live', '0.8.86', {NEXT_VERSION: '0.8.90', NEXT_WHY: 'sent'}), w);
  assert.equal(w.messages.length, 1);
  assert.match(w.messages[0].text, /Jobadabra 0\.8\.86 is live.*Microsoft accepted it\. 0\.8\.90 is sent next\./s);
  assert.ok(lines.includes('pick=1'), 'the workflow starts the pick (msix-store-weekly.yml)');
  assert.deepEqual(w.dispatched, [], 'the watcher never starts msix-store.yml itself: the pick is the one way there');
  assert.deepEqual(await tell(w.env('live'), w), ['nothing to tell: 0.8.86 is not pending'], 'the next hourly run: told once, asked once');
  assert.equal(w.messages.length, 1, 'exactly once');
  assert.ok(w.tags.has('msstore-followed-0.8.86'));
});

test('the acceptance\'s next line: the pick, two this week, or nothing newer yet; unknown says nothing', () => {
  assert.equal(nextLine({version: '0.9.97', why: 'sent'}), '0.9.97 is sent next.');
  assert.equal(nextLine({why: 'cap'}), 'Two versions went out in the last 7 days. The next one waits until Monday or Thursday.');
  assert.equal(nextLine({why: 'none'}), 'Nothing newer to send yet: the next stable goes once it is a day old.');
  assert.equal(nextLine({}), '');
  assert.match(messageOf('live', {version: '0.9.96', next: {why: 'none'}}).text, /Microsoft accepted it\. Nothing newer to send yet/);
});

test('refused: the owner hears the reason and nothing is started', async () => {
  const w = world();
  const lines = await tell(w.env('failed'), w);
  assert.ok(!lines.includes('pick=1'), 'a refusal never asks for the pick');
  assert.equal(w.messages.length, 1);
  assert.match(w.messages[0].text, /Microsoft did not accept Jobadabra 0\.8\.86.*Why: bad capability.*not sent again by itself/s);
  assert.deepEqual(w.dispatched, []);
});

test('an older pending version is told it left review, not given a verdict it never got', async () => {
  const w = world({submitted: ['0.8.86', '0.9.6']});
  await tell(w.env('live', '0.9.6'), w);   // 0.9.6 is the version the status was read for
  assert.deepEqual(w.dispatched, []);
  assert.match(w.messages[0].text, /Microsoft Store review of 0\.8\.86 ended.*left Microsoft(&#39;|')s review/s);
  assert.match(w.messages[1].text, /0\.9\.6 is live/);
  assert.ok(w.tags.has('msstore-followed-0.8.86') && w.tags.has('msstore-followed-0.9.6'));
});

test('a Telegram refusal is seen, not swallowed: the claim is released so the next hour tries again, and nothing is sent on before the owner knows', async () => {
  const w = world({down: true});
  await assert.rejects(tell(w.env('live'), w), /did not reach Telegram/);
  assert.ok(!w.tags.has('msstore-announced-0.8.86'), 'claim released');
  assert.deepEqual(w.dispatched, []);
});

test('still in review or nothing pending: no message and no submit', async () => {
  const waiting = world();
  assert.deepEqual(await tell(waiting.env('waiting'), waiting), ['nothing to tell: still in review']);
  const none = world({submitted: []});
  await tell(none.env('live'), none);
  assert.deepEqual([none.messages, none.dispatched], [[], []]);
  assert.match(messageOf('failed', {version: '0.8.86', reason: 'x', repo: 'o/r', run: 'u'}).text, /gh workflow run msix-store\.yml -R o\/r --ref main -f tag=desktop-v0\.8\.86/);
});

test('the verdict is for the version the status was read for: a version that is not pending, or a newer one submitted since, is not announced as it', async () => {
  const w = world({submitted: ['0.9.4', '0.9.5']});
  await tell(w.env('live', '0.9.4'), w);   // 0.9.5 was submitted while the Windows job read 0.9.4's status
  assert.match(w.messages[0].text, /0\.9\.4 is live/);
  assert.ok(!w.tags.has('msstore-announced-0.9.5') && !w.tags.has('msstore-followed-0.9.5'), '0.9.5 stays pending for its own look');
  assert.deepEqual(await tell(w.env('live', '0.9.7'), w), ['nothing to tell: 0.9.7 is not pending']);
});

test('only "already exists" means a held claim: a refused tag creation is an error, not a silent skip', async () => {
  const answer = (status, message) => async () => ({ok: status < 400, status, json: async () => ({message})});
  const env = {GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: 'abc', GH_TOKEN: 't'};
  assert.equal(await github(env, answer(422, 'Reference already exists')).claim('msstore-announced-1.0.0'), false);
  assert.equal(await github(env, answer(201, '')).claim('msstore-announced-1.0.0'), true);
  await assert.rejects(github(env, answer(422, 'Repository rule violations found: creations being restricted')).claim('msstore-announced-1.0.0'), /GitHub 422/);
});

// Guard: release — without it the Store watcher goes red every hour and a real Partner Center failure hides among those reds (7 Nov 2026).
test('a green check clears a streak that was never started: GitHub\'s 422 "Reference does not exist" is not an error (7 Nov 2026: the watcher was red every hour)', async () => {
  const answer = (status, message) => async () => ({ok: status < 400, status, json: async () => ({message})});   // 422 + this message = what gh api returned for a missing tag
  const env = {GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: 'abc', GH_TOKEN: 't'};
  assert.deepEqual(await recovered(env, {gh: github(env, answer(422, 'Reference does not exist'))}), ['broken streak cleared']);
  assert.deepEqual(await recovered(env, {gh: github(env, answer(204, ''))}), ['broken streak cleared']);
  await assert.rejects(recovered(env, {gh: github(env, answer(422, 'Repository rule violations found: deletions being restricted'))}), /GitHub 422 \(Repository rule violations/);
  await assert.rejects(recovered(env, {gh: github(env, answer(422, 'Repository does not exist'))}), /GitHub 422/);
});

test('a failing check tells the owner once per broken streak; a green check ends the streak; a refused send is retried', async () => {
  const w = world();
  w.gh.releaseIfHeld = async name => { w.tags.delete(name); };
  const env = w.env('live');
  await broken(env, w);
  await broken(env, w);   // the next hour, still broken
  assert.equal(w.messages.length, 1, 'once per streak');
  assert.match(w.messages[0].text, /Store watcher is failing/);
  await recovered(env, w);
  await broken(env, w);
  assert.equal(w.messages.length, 2, 'a new streak tells again');
  const down = world({down: true});
  await assert.rejects(broken(down.env('live'), down), /did not reach Telegram/);
  assert.ok(!down.tags.has('msstore-watch-broken'), 'claim released so the next hour retries');
});

// The owner's scenario of 8 Nov 2026 ("It tells you once" came twice, runs 42466803520 and 42471046179): Telegram delivered it, the request timed out, the claim was released, the next hour told again.
test('a send that timed out may have arrived: the claim stays, the next hour does not tell again; a real refusal still releases it', async () => {
  const {send} = await import('../../../e2e/ci-alert.mjs');
  const env = {CI_ALERTS_TELEGRAM_BOT_TOKEN: 't', CI_ALERTS_TELEGRAM_CHAT_ID: 'c'};
  const timedOut = async () => { throw Object.assign(new Error('The operation was aborted due to timeout'), {name: 'TimeoutError'}); };
  assert.match(await send('x', env, timedOut), /^ci-alert: unsure \(TimeoutError/);
  assert.match(await send('x', env, async () => ({ok: false, status: 502})), /^ci-alert: not sent \(Telegram 502\)/, 'positive control: a refusal is still not delivered');
  const w = world();
  let calls = 0;
  w.sender = async (text, e) => { calls++; return send(text, {...env, ...e}, timedOut); };
  const run = w.env('live');
  await broken(run, w);
  await broken(run, w);   // the next hour, still broken
  assert.equal(calls, 1, 'told once although the first send timed out');
  assert.ok(w.tags.has('msstore-watch-broken'), 'the claim stays');
});
