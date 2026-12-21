// Guard: a release that ends without reaching testers or stable tells the owner (owner, 5 Nov 2026: "I didn't get any notification. I should have", beta 0.9.12, run 42056409953:
// the Mac build failed, no lane was offered, and the only alert step is skipped when nothing was offered). One alert names the version, the lane, the step and the run link; through the
// switchboard first (Admin → Operations → Notifications), the old CI-alerts bot when the switchboard cannot deliver. Fake fetch only: never the real Telegram or site.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {alertReleaseFailed, failedLanes, gateOf} from '../../release-failed-alert.mjs';
import {send} from '../../ci-alert.mjs';

const RUN = {GITHUB_REPOSITORY: 'o/jobadabra', GITHUB_SERVER_URL: 'https://github.com', GITHUB_RUN_ID: '42056409953', SELFHEAL_PUBLISH_KEY: 'key-1',
  CI_ALERTS_TELEGRAM_BOT_TOKEN: '111:OLD', CI_ALERTS_TELEGRAM_CHAT_ID: '42'};
const ok = {result: 'success'}, skipped = {result: 'skipped'}, failure = {result: 'failure'};
// What `toJSON(needs)` of the beta's last job holds: Mac's build failed (so its tests and release were skipped), Windows built but its E2E gate went red.
const OWNERS_RUN = {changes: ok, build: failure, windows: ok, 'test-mac': skipped, 'test-windows': failure, 'release-mac': skipped, 'release-windows': skipped, 'release-mac-offer': skipped, 'release-windows-offer': skipped};

// A fake site + Telegram: records every call; `site` is the status /ops/notify answers (or 'down').
function net({site = 503, body = {ok: false, why: 'channel-not-connected'}} = {}) {
  const calls = [];
  const fetcher = async (url, init = {}) => {
    calls.push({url: String(url), method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : null});
    if (String(url).includes('/ops/notify')) { if (site === 'down') throw new Error('network'); return new Response(JSON.stringify(body), {status: site}); }
    return new Response('{"ok":true}', {status: 200});
  };
  return {calls, fetcher, site: () => calls.filter(call => call.url.includes('/ops/notify')), bot: () => calls.filter(call => call.url.includes('api.telegram.org'))};
}

test('failedLanes: the first stage that is not green names the step; a skipped stage after a failure is never the cause', () => {
  assert.deepEqual(failedLanes(OWNERS_RUN), [{lane: 'Mac', step: 'Build', result: 'failure'}, {lane: 'Windows', step: 'E2E gate', result: 'failure'}]);
  assert.deepEqual(failedLanes({...OWNERS_RUN, build: ok, 'test-mac': skipped}).map(l => [l.lane, l.step]), [['Mac', 'E2E gate'], ['Windows', 'E2E gate']], 'a green build whose gate was skipped: the gate did not run');
  assert.deepEqual(failedLanes({...OWNERS_RUN, build: ok, 'test-mac': ok, 'release-mac': failure}).map(l => [l.lane, l.step])[0], ['Mac', 'Lane check']);
});

// Owner, 21 Dec 2026, the hot path: no test job runs, so a skipped one must not read as the failure, and one platform offered is not a failed release.
test('a hot beta: each platform is judged by its own build and offer, never by the tests it does not run', async () => {
  const hot = {...OWNERS_RUN, changes: {result: 'success', outputs: {hot: 'true'}}, 'test-windows': skipped, 'hot-mac': skipped, 'hot-windows': ok};
  assert.deepEqual(failedLanes(hot, {gate: false}), [{lane: 'Mac', step: 'Build', result: 'failure'}]);
  assert.deepEqual(failedLanes({...hot, build: ok, 'hot-mac': failure}).map(l => [l.lane, l.step]), [['Mac', 'Offer']]);
  const quiet = net();
  assert.match(await alertReleaseFailed({kind: 'beta', version: '0.9.90', needs: hot, env: RUN, fetcher: quiet.fetcher}), /nothing to tell/);
  const n = net();
  await alertReleaseFailed({kind: 'beta', version: '0.9.90', needs: {...hot, windows: failure, 'hot-windows': skipped}, env: RUN, fetcher: n.fetcher});
  assert.ok(!/E2E gate/.test(n.site()[0].body.text), n.site()[0].body.text);
});

test('the owner\'s run: a beta whose build fails sends ONE alert naming the version, the lane, the step and the run link', async () => {
  const n = net({site: 503});
  const line = await alertReleaseFailed({kind: 'beta', version: '0.9.12', needs: OWNERS_RUN, env: RUN, fetcher: n.fetcher});
  assert.match(line, /sent/);
  const text = n.site()[0].body.text;
  assert.equal(n.site()[0].body.event, 'release-failed');
  for (const word of ['0.9.12', 'Mac', 'Build', 'Windows', 'E2E gate', 'https://github.com/o/jobadabra/actions/runs/42056409953']) assert.ok(text.includes(word), `${word} in: ${text}`);
  assert.equal(n.bot().length, 1, 'the switchboard could not deliver (Engineering not connected): the old CI-alerts bot sends it, once');
  assert.ok(n.bot()[0].url.includes('/bot111:OLD/'));
  assert.deepEqual(n.site().at(-1).body, {event: 'release-failed', fallback: true, state: 'beta:0.9.12'}, 'and the switchboard is told it was sent without it');
});

// Beta 0.9.50 (run 48461063507): the shared Mac + Linux wizard suite went red; Windows built and passed its own gate, and its lane check refused because of that suite.
test('beta 0.9.50: the alert names the red job, not only the stage, so a red shared suite does not read as a Windows failure', async () => {
  const needs = {...OWNERS_RUN, build: ok, 'test-mac': failure, 'test-windows': ok, 'release-windows': failure};
  const jobs = {jobs: [{name: 'E2E · Mac + Linux · wizard', conclusion: 'failure', html_url: 'u1'}, {name: 'Release · Windows beta', conclusion: 'failure', html_url: 'u2'},
    {name: 'Release · Mac beta', conclusion: 'failure', html_url: 'u3'}, {name: 'Unit tests · Mac', conclusion: 'success', html_url: 'u4'}]};
  const calls = [];
  const fetcher = async (url, init = {}) => {
    calls.push({url: String(url), body: init.body ? JSON.parse(init.body) : null});
    if (String(url).includes('/actions/runs/42056409953/jobs')) return new Response(JSON.stringify(jobs), {status: 200});
    return new Response(JSON.stringify({ok: true, sent: true, id: 7}), {status: 200});
  };
  await alertReleaseFailed({kind: 'beta', version: '0.9.50', needs, env: RUN, fetcher});
  const text = calls.find(call => call.url.includes('/ops/notify')).body.text;
  assert.ok(text.includes('Red: E2E · Mac + Linux · wizard'), text);
  assert.ok(!/Red:[^\n]*Release · /.test(text), `a lane job is a consequence, not named as red while a suite is: ${text}`);
});

test('a red lane job alone is still named, and an unreadable jobs list leaves the lanes as they were', async () => {
  const needs = {...OWNERS_RUN, build: ok, 'test-mac': ok, 'test-windows': ok, 'release-mac': failure, 'release-windows': failure};
  const only = {jobs: [{name: 'Release · Mac beta', conclusion: 'failure', html_url: 'u'}]};
  const run = async answer => { const calls = []; await alertReleaseFailed({kind: 'beta', version: '0.9.51', needs, env: RUN, fetcher: async (url, init = {}) => {
    calls.push({url: String(url), body: init.body ? JSON.parse(init.body) : null});
    return String(url).includes('/jobs') ? answer() : new Response(JSON.stringify({ok: true, sent: true, id: 8}), {status: 200}); }}); return calls.find(call => call.url.includes('/ops/notify')).body.text; };
  assert.ok((await run(() => new Response(JSON.stringify(only), {status: 200}))).includes('Red: Release · Mac beta'));
  const blind = await run(() => new Response('{}', {status: 502}));
  assert.ok(blind.includes('Mac: Lane check failed') && !blind.includes('Red:'), blind);
});

test('the switchboard first: when it delivers or holds the alert (owner\'s switch), the old bot is not used', async () => {
  const delivered = net({site: 200, body: {ok: true, sent: true, id: 5}});
  await alertReleaseFailed({kind: 'beta', version: '0.9.12', needs: OWNERS_RUN, env: RUN, fetcher: delivered.fetcher});
  assert.deepEqual([delivered.site().length, delivered.bot().length], [1, 0]);
  assert.equal(delivered.site()[0].headers.Authorization, 'Bearer key-1');
  assert.equal(delivered.site()[0].url, 'https://www.jobadabra.top/ops/notify');
  const held = net({site: 200, body: {ok: true, sent: false, why: 'off'}});
  const line = await alertReleaseFailed({kind: 'beta', version: '0.9.12', needs: OWNERS_RUN, env: RUN, fetcher: held.fetcher});
  assert.deepEqual([held.bot().length, /off/.test(line)], [0, true]);
});

test('fail-open: the site down, no key, or an event the site does not know all still reach the owner through the old bot', async () => {
  for (const [name, n, env] of [['site down', net({site: 'down'}), RUN], ['no key', net(), {...RUN, SELFHEAL_PUBLISH_KEY: ''}], ['unknown event', net({site: 400, body: {ok: false, why: 'unknown-event'}}), RUN]]) {
    await alertReleaseFailed({kind: 'beta', version: '0.9.12', needs: OWNERS_RUN, env, fetcher: n.fetcher});
    assert.equal(n.bot().length, 1, name);
  }
});

test('a 200 that is not the switchboard\'s JSON (a proxy page) is not a hold: the old bot sends it (Gitar on #3293)', async () => {
  const calls = [];
  const fetcher = async (url, init = {}) => { calls.push(String(url)); return String(url).includes('/ops/notify') ? new Response('<html>maintenance</html>', {status: 200}) : new Response('{"ok":true}', {status: 200}); };
  await alertReleaseFailed({kind: 'beta', version: '0.9.12', needs: OWNERS_RUN, env: RUN, fetcher});
  assert.equal(calls.filter(url => url.includes('api.telegram.org')).length, 1);
});

test('no alert when a lane WAS offered (the release alert says which lane missed) or when nothing failed', async () => {
  for (const needs of [{...OWNERS_RUN, windows: ok, 'test-windows': ok, 'release-windows': ok, 'release-windows-offer': ok},
    {changes: ok, build: ok, windows: ok, 'test-mac': ok, 'test-windows': ok, 'release-mac': ok, 'release-windows': ok, 'release-mac-offer': ok, 'release-windows-offer': ok}]) {
    const n = net();
    assert.match(await alertReleaseFailed({kind: 'beta', version: '0.9.12', needs, env: RUN, fetcher: n.fetcher}), /nothing to tell/);
    assert.equal(n.calls.length, 0);
  }
});

// Code review of 3/4b: a "Build only" run leaves `gate` EMPTY (its plan step is skipped); every test and release job is skipped by design, and a healthy one must not alert.
const BUILD_ONLY = {changes: ok, build: ok, windows: ok, 'test-mac': skipped, 'test-windows': skipped, 'release-mac': skipped, 'release-windows': skipped, 'release-mac-offer': skipped, 'release-windows-offer': skipped};
test('a healthy build-only run (gate empty) says nothing; a build-only run whose build failed says "Build failed" and nothing about a gate', async () => {
  assert.deepEqual([gateOf(''), gateOf(undefined), gateOf('false'), gateOf('true')], [false, false, false, true]);
  const healthy = net();
  assert.match(await alertReleaseFailed({kind: 'beta', version: '0.9.13', needs: BUILD_ONLY, gate: gateOf(''), env: RUN, fetcher: healthy.fetcher}), /nothing to tell/);
  assert.equal(healthy.calls.length, 0);
  const broken = net();
  await alertReleaseFailed({kind: 'beta', version: '0.9.13', needs: {...BUILD_ONLY, build: failure}, gate: gateOf(''), env: RUN, fetcher: broken.fetcher});
  const text = broken.site()[0].body.text;
  assert.ok(text.includes('Build failed') && text.includes('Mac') && !text.includes('E2E gate') && !text.includes('Windows'), text);
});

test('a job that timed out (it reads "cancelled") is told, not silent: a hung build must reach the owner (a cancelled RUN is said plainly, below)', async () => {
  const n = net();
  await alertReleaseFailed({kind: 'beta', version: '0.9.12', needs: {...OWNERS_RUN, build: {result: 'cancelled'}}, env: RUN, fetcher: n.fetcher});
  assert.match(n.site()[0].body.text, /Build was cancelled/);
});

// Coordinator 27, 18 Dec 2026: beta-by-hand run 50284693090 (0.9.66) was cancelled to restart on main's head as 0.9.67, and its clean-up job still ran this step: the alert read
// "🔴 Beta 0.9.66 did not ship · Mac: Build was cancelled · Red: Anything new?, Build · Mac, …", a failure. A run cancelled before its first job finished says so plainly, with no red list.
test('a cancelled RUN says it was cancelled, plainly, with no red jobs and no "did not ship"', async () => {
  const cancelled = {result: 'cancelled'};
  const CANCELLED_RUN = {changes: cancelled, build: cancelled, windows: cancelled, 'test-mac': cancelled, 'test-windows': cancelled, 'release-mac': cancelled, 'release-windows': cancelled,
    'release-mac-offer': cancelled, 'release-windows-offer': cancelled, cleanup: ok};
  const n = net(), asked = [];
  const fetcher = async (url, init) => { if (String(url).includes('/jobs')) asked.push(url); return n.fetcher(url, init); };
  await alertReleaseFailed({kind: 'beta', version: '0.9.66', needs: CANCELLED_RUN, env: RUN, fetcher});
  const text = n.site()[0].body.text;
  assert.match(text, /Beta 0\.9\.66 was cancelled/);
  assert.doesNotMatch(text, /did not ship|Red:|🔴/);
  assert.deepEqual(asked, [], 'the red jobs are not read: a cancelled job is no fault');
});

test('a stable promotion that failed names the step it was given', async () => {
  const n = net();
  await alertReleaseFailed({kind: 'stable', version: '0.9.12', lanes: [{lane: 'Stable', step: 'Promote to stable', result: 'failure'}], env: RUN, fetcher: n.fetcher});
  const text = n.site()[0].body.text;
  assert.ok(text.includes('Stable 0.9.12 did not ship') && text.includes('Promote to stable failed'), text);
});

test('a failing alert never fails the release: a throwing network gives a line, not an error', async () => {
  const line = await alertReleaseFailed({kind: 'beta', version: '0.9.12', needs: OWNERS_RUN, env: RUN, fetcher: async () => { throw new Error('boom'); }});
  assert.match(line, /not sent/);
});

test('send(): without an event it is the old bot only, exactly as before', async () => {
  const n = net();
  assert.match(await send('hello', RUN, n.fetcher), /sent/);
  assert.deepEqual([n.site().length, n.bot().length], [0, 1]);
});

test('repeated runs of one release carry the same state; another version or kind carries a new state', async () => {
  const n = net({site: 200, body: {ok: true, sent: true}});
  for (const [kind, version, run] of [['beta', '0.9.46', '1'], ['beta', '0.9.46', '2'], ['beta', '0.9.47', '3'], ['stable', '0.9.46', '4']]) {
    await alertReleaseFailed({kind, version, needs: OWNERS_RUN, env: {...RUN, GITHUB_RUN_ID: run}, fetcher: n.fetcher});
  }
  assert.deepEqual(n.site().map(call => call.body.state), ['beta:0.9.46', 'beta:0.9.46', 'beta:0.9.47', 'stable:0.9.46']);
  assert.equal(n.bot().length, 0);
});

// Coordinator 27, 18 Dec 2026: beta 0.9.69 (run 50326669295) was cancelled at 15:38 by the next beta, AFTER "Anything new?" and both builds were green, so cancelledRun (which reads
// only `changes`) missed it, and every cancelled job read as red: "Red: Main's CI on b970cf3 · …, E2E · Mac + Linux · apply-4of8, Unit tests · Mac and 15 more". Main's own CI on
// b970cf3 (run 50325102305) had been cancelled by a newer merge. Recorded from that run: nothing failed, so nothing is red.
const CANCELLED_LATE = {changes: ok, build: ok, windows: ok, 'test-mac': {result: 'cancelled'}, 'test-windows': {result: 'cancelled'}, 'main-ci': {result: 'cancelled'},
  'release-mac': {result: 'cancelled'}, 'release-windows': {result: 'cancelled'}, 'release-mac-offer': {result: 'cancelled'}, 'release-windows-offer': {result: 'cancelled'}};
const RUN_50326669295 = {jobs: [
  {name: 'Anything new?', conclusion: 'success'}, {name: 'Build · Mac', conclusion: 'success'}, {name: 'Build · Windows', conclusion: 'success'},
  {name: 'Main\'s CI on b970cf3 · main\'s head · 9 minutes ago', conclusion: 'cancelled'}, {name: 'E2E · Mac + Linux · apply-4of8', conclusion: 'cancelled'},
  {name: 'Unit tests · Mac', conclusion: 'cancelled'}, {name: 'E2E · Windows · apply-4of8', conclusion: 'cancelled'}, {name: 'E2E · Mac + Linux · jobs', conclusion: 'success'},
  {name: 'Release · Mac beta', conclusion: 'cancelled'}, {name: 'Release · Windows beta', conclusion: 'cancelled'}, {name: 'Beta 0.9.69 · clean up old builds', conclusion: 'in_progress'},
].map((job, at) => ({...job, html_url: `u${at}`}))};
// Main's build.yml runs as the API listed them (18 Dec 2026): b970cf3 and b204797 were each cancelled when a newer merge started its CI.
const MAIN_RUNS = {workflow_runs: [['25f36cf…', null, '2026-12-18T15:41:34Z'], ['b204797…', 'cancelled', '2026-12-18T15:36:30Z'], ['f4876ad…', null, '2026-12-18T15:29:52Z'],
  ['b970cf3…', 'cancelled', '2026-12-18T15:19:25Z']].map(([sha, conclusion, at]) => ({head_sha: sha.replace('…', '0'.repeat(33)), conclusion, created_at: at}))};
const answerFor = (url, jobs, mainRuns = MAIN_RUNS) => (String(url).includes('/workflows/build.yml/runs') ? new Response(JSON.stringify(mainRuns), {status: 200})
  : String(url).includes('/jobs') ? new Response(JSON.stringify(jobs), {status: 200}) : new Response(JSON.stringify({ok: true, sent: true, id: 9}), {status: 200}));
const alertOn = async (needs, jobs, mainRuns) => {
  const calls = [];
  await alertReleaseFailed({kind: 'beta', version: '0.9.69', needs, env: RUN, fetcher: async (url, init = {}) => {
    calls.push({url: String(url), body: init.body ? JSON.parse(init.body) : null});
    return answerFor(url, jobs, mainRuns);
  }});
  return calls.find(call => call.url.includes('/ops/notify')).body.text;
};

test('beta 0.9.69: a run cancelled after its builds names no job red, and says main\'s CI was cancelled by a newer merge', async () => {
  const text = await alertOn(CANCELLED_LATE, RUN_50326669295);
  assert.match(text, /Beta 0\.9\.69 was cancelled/);
  assert.doesNotMatch(text, /Red:|🔴|did not ship/, text);
  assert.ok(text.includes('Main\'s CI on b970cf3: cancelled (a newer merge replaced it)'), text);
});

test('a real failure among cancelled jobs: Red names only the failed job, never a cancelled one', async () => {
  const jobs = {jobs: RUN_50326669295.jobs.map(job => job.name === 'Unit tests · Mac' ? {...job, conclusion: 'failure'} : job)};
  const text = await alertOn({...CANCELLED_LATE, 'test-mac': failure}, jobs);
  assert.match(text, /did not ship/);
  assert.ok(text.includes('Red: Unit tests · Mac'), text);
  assert.ok(!/Red:[^\n]*(apply-4of8|Main's CI)/.test(text), `a cancelled job is not red: ${text}`);
  assert.ok(text.includes('Main\'s CI on b970cf3: cancelled (a newer merge replaced it)'), text);
});

// Coordinator 27, 18 Dec 2026: beta 0.9.70 (run 50328731728) was cancelled by hand during its builds; the alert read "did not ship · Mac: Build was cancelled · Windows: Build was
// cancelled · Red: Build · Windows, Build · Mac, Main's CI on b204797 … and 2 more". Recorded from that run.
test('beta 0.9.70: a run cancelled during its builds is the grey "was cancelled" card, with no Red line', async () => {
  const c = {result: 'cancelled'};
  const needs = {changes: ok, build: c, windows: c, 'main-ci': c, 'test-mac': c, 'test-windows': c, 'release-mac': c, 'release-windows': c, 'release-mac-offer': c, 'release-windows-offer': c};
  const jobs = {jobs: [['Anything new?', 'success'], ['Build · Windows', 'cancelled'], ['Build · Mac', 'cancelled'], ['Main\'s CI on b204797 · main\'s head · 3 minutes ago', 'cancelled'],
    ['matrix.name || format(\'E2E · Mac + Linux · {0}\', matrix.key)', 'cancelled'], ['matrix.name || format(\'E2E · Windows · {0}\', matrix.key)', 'cancelled'],
    ['Beta 0.9.70 · clean up old builds', 'in_progress'], ['Release · Windows beta', 'cancelled'], ['Release · Mac beta', 'cancelled'], ['Release · Mac beta · offer', 'cancelled'],
    ['Release · Windows beta · offer', 'cancelled']].map(([name, conclusion], at) => ({name, conclusion, html_url: `u${at}`}))};
  const calls = [];
  await alertReleaseFailed({kind: 'beta', version: '0.9.70', needs, env: RUN, fetcher: async (url, init = {}) => {
    calls.push({url: String(url), body: init.body ? JSON.parse(init.body) : null});
    return answerFor(url, jobs);
  }});
  const text = calls.find(call => call.url.includes('/ops/notify')).body.text;
  assert.match(text, /Beta 0\.9\.70 was cancelled/);
  assert.doesNotMatch(text, /Red:|🔴|did not ship/, text);
  assert.ok(text.includes('Main\'s CI on b204797: cancelled (a newer merge replaced it)'), text);
});

// Codex review on #4908: the beta's main's-CI job only WAITS for main's build.yml; its cancellation proves nothing about main's run, so the reason is said only when main's own run was
// cancelled and a newer one started. A manual cancel with main's CI still running (or unreadable) says "cancelled" alone.
test('the reason "a newer merge replaced it" needs main\'s own run cancelled and a newer one; otherwise just "cancelled"', async () => {
  const running = {workflow_runs: MAIN_RUNS.workflow_runs.map(run => run.head_sha.startsWith('b970cf3') ? {...run, conclusion: null} : run)};
  for (const mainRuns of [running, {message: 'unreadable'}]) {
    const text = await alertOn(CANCELLED_LATE, RUN_50326669295, mainRuns);
    assert.ok(text.includes('Main\'s CI on b970cf3: cancelled') && !text.includes('a newer merge'), text);
  }
});

// Claude review on #4908: an unreadable jobs list proves no job failed, so a run whose lanes all read cancelled stays "did not ship" (with no Red list), never the grey card.
test('an unreadable jobs list never turns the alert into "was cancelled"', async () => {
  const calls = [];
  await alertReleaseFailed({kind: 'beta', version: '0.9.71', needs: CANCELLED_LATE, env: RUN, fetcher: async (url, init = {}) => {
    calls.push({url: String(url), body: init.body ? JSON.parse(init.body) : null});
    return String(url).includes('/jobs') ? new Response('{}', {status: 502}) : new Response(JSON.stringify({ok: true, sent: true, id: 11}), {status: 200});
  }});
  const text = calls.find(call => call.url.includes('/ops/notify')).body.text;
  assert.match(text, /did not ship/);
  assert.doesNotMatch(text, /Red:|Beta 0\.9\.71 was cancelled/, text);
});
