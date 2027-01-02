// Settings → Schedules shows what a person cares about: Find jobs and Check Gmail & Calendar. The employer run and Insights are not rows (owner, 5 Nov 2026: the product sends insights).
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CHOICES, cadence, crons} from '../../../lib/cadence.js';
import {hostedRuns, nextWord, readyNoticeDue, refusedWords, scheduleWith, searchNextAt, shortPlace, shortWhen, whereRuns} from '../../../renderer/schedule-line.js';

const read = name => readScreenSource(new URL(`../../../renderer/${name}`, import.meta.url), 'utf8');

test('Schedules has four rows, Find jobs, Gmail, Ready to send and Apply for me, and no employer or Insights row', () => {
  const html = read('index.html');
  const block = html.slice(html.indexOf('id="setting-schedule"'), html.indexOf('id="setting-focus"'));
  assert.deepEqual([...block.matchAll(/data-schedule="([a-z]+)"/g)].map(m => m[1]), ['search', 'mail', 'ready', 'apply']);
  assert.doesNotMatch(block, /More employers|Insights/);
});

test('Reports → Insights has no switch: the product sends insights, and a saved choice is still read by the engine as before', () => {
  assert.doesNotMatch(read('pages/reports.js'), /insightsSwitch|insights-switch/);
  assert.equal(cadence({schedule: {insights: 'off'}}).insights, 'off');   // lib/pipeline-args.js and lib/github.js read it as they did
  assert.equal(cadence({}).insights, 'daily');
});

test('saving one row writes only that row: a new install is not switched to a daily employer run', () => {
  assert.deepEqual(scheduleWith(undefined, 'search', 6), {search: 6});
  assert.deepEqual(scheduleWith({scout: 'daily', mail: 1}, 'insights', 'off'), {scout: 'daily', mail: 1, insights: 'off'});   // a saved choice stays as it was
  const saved = scheduleWith(undefined, 'mail', 1);
  assert.equal(cadence({schedule: saved}).scout, 'off');
  assert.equal(crons({schedule: saved})['scout.yml'], null);
});

test('an older install pinned to daily keeps that pace inside its scheduled search, and no timer of its own (lib/search-steps.js scoutDue)', () => {
  const pinned = {schedule: {scout: 'daily'}};
  assert.equal(cadence(pinned).scout, 'daily');
  assert.equal(crons(pinned)['scout.yml'], null);
});

test('what people act on does not name the employer search: the few-jobs button, the Find jobs words, the progress step and its chip (owner, 5 Nov 2026)', async () => {
  const few = read('pages/activity-few-jobs.js'), html = read('index.html'), steps = readScreenSource(new URL('../../../lib/search-steps.js', import.meta.url), 'utf8');
  assert.match(few, /'secondary item-action', 'Search wider'/);
  assert.doesNotMatch(few + html + steps, /Find more employers|finds more employers|finding more employers|Growing your sources/);
  const {stepChips} = await import('../../../renderer/find-card-model.js');
  const label = line => stepChips(['Searching job boards…', line]).map(chip => `${chip.label}:${chip.state}`).join(' ');
  assert.match(label('Searching wider…'), /Wider search:active/);
  assert.match(label('Growing your sources: finding more employers…'), /Wider search:active/, 'a log written before 5 Nov still draws its step');
});

test('Ready to send and Apply for me are live rows (owner, 13 Dec 2026): a frequency, an e-mail switch slot and a state, never Coming soon', () => {
  const html = read('index.html');
  for (const kind of ['ready', 'apply']) {
    const row = html.slice(html.indexOf(`<select data-schedule="${kind}"`), html.indexOf(`data-schedule-state="${kind}"`));
    assert.deepEqual([...row.matchAll(/<option value="(\d)"/g)].map(m => Number(m[1])).sort(), CHOICES[kind], 'the choices the app accepts');
    assert.match(row, /data-mail-slot="app-/);
    assert.match(whereRuns(kind, {hostedOn: true, cloudRepo: 'me/jobs'}), /while open$/, 'Always on alone does not move it: the person has to agree first');
    assert.match(whereRuns(kind, {hostedOn: true, formsToo: true}), /^Our servers/);
    assert.match(whereRuns(kind, {hostedOn: false, formsToo: true}), /while open$/);
  }
  assert.doesNotMatch(html, /Coming soon|is-soon/);
});

test('the notice about Ready to send is owed once, to an install that is set up and has it on (owner, 13 Dec 2026)', () => {
  assert.equal(readyNoticeDue({setupDone: true}), true, 'an existing install, after the update');
  assert.equal(readyNoticeDue({setupDone: true, schedule: {ready: 1}}), true);
  assert.equal(readyNoticeDue({setupDone: true, schedule: {ready: 0}}), false);
  assert.equal(readyNoticeDue({setupDone: true, readyToldAt: '2026-12-14T08:00:00Z'}), false);
  assert.equal(readyNoticeDue({}), false, 'in setup: its last step says it');
});

test('each job says where it really runs: Find jobs by Always on, Gmail always this Mac (owner, 5 Nov 2026: "say where")', () => {
  assert.equal(whereRuns('search', {}), `This ${process.platform === 'win32' ? 'PC' : 'Mac'}, while open`);
  assert.equal(whereRuns('search', {cloudRepo: 'me/jobs'}), `GitHub, your ${process.platform === 'win32' ? 'PC' : 'Mac'} can be off`);
  assert.equal(whereRuns('search', {hostedOn: true}), `Our servers, your ${process.platform === 'win32' ? 'PC' : 'Mac'} can be off`);
  assert.equal(whereRuns('search', {hostedOn: true, cloudRepo: 'me/jobs'}), `Our servers, your ${process.platform === 'win32' ? 'PC' : 'Mac'} can be off`);   // both on: ours is the one the person turned on in the app
  for (const where of [{}, {cloudRepo: 'me/jobs'}, {hostedOn: true}]) assert.equal(whereRuns('mail', where), `This ${process.platform === 'win32' ? 'PC' : 'Mac'}, while open`);
});

test('Find jobs keeps its next run time under "On" wherever it runs: the server\'s on our servers, the app\'s on GitHub or this Mac (owner, 5 Nov 2026)', () => {
  assert.equal(searchNextAt({appAt: 111}), 111);                                         // this Mac or GitHub: lib/schedule.js
  assert.equal(searchNextAt({hostedOn: true, hostedAt: '2026-11-07T07:00:00Z', appAt: 111}), '2026-11-07T07:00:00Z');   // never the Mac's own time beside "Our servers"
  assert.equal(searchNextAt({hostedOn: true, appAt: 111}), null);                         // the server has not said: no time, not the Mac's
});

test('"Our servers" is named only while they really run the search, and a garbled server time prints nothing (review, 5 Nov 2026)', () => {
  assert.equal(hostedRuns({on: true, schedule: {state: 'active'}}), true);
  assert.equal(hostedRuns({on: true, schedule: null}), true);                          // on, the server has not answered yet
  assert.equal(hostedRuns({on: true, schedule: {state: 'paused', pause_reason: 'inactive'}}), false);   // paused: nothing runs there, so say where it does
  assert.equal(hostedRuns({on: false}), false);
  assert.equal(hostedRuns(undefined), false);
  const now = new Date(2026, 10, 6, 10, 0);
  assert.equal(nextWord(new Date(2026, 10, 6, 21, 21), now), 'Today 21:21');
  assert.equal(nextWord(new Date(2026, 10, 7, 7, 0), now), 'Tomorrow 07:00');
  assert.equal(nextWord('garbage', now), '');
  assert.equal(nextWord(null, now), '');
});

test('Schedules redraws its place and time when the servers\' state arrives or GitHub changes, not only on the next activity update (review, 5 Nov 2026)', () => {
  const cloud = read('pages/connections.js');
  assert.match(cloud.slice(cloud.indexOf('export function showCloud')), /drawAlwaysOn\(\);/);
  assert.match(cloud, /function drawAlwaysOn\(\) \{\s*showRunMode\(\);\s*drawChoice\(\);\s*showScheduleState\(\);/);
  assert.match(cloud, /addEventListener\(READ, drawAlwaysOn\)/, 'our servers\' state: pages/always-on-state.js');
});

test('Schedules has an "E-mail me" column (owner, 8 Nov 2026: V1): every row has the same cells as the head, Find jobs carries the one switch slot, and no row has a mail line of its own', () => {
  const html = read('index.html');
  const block = html.slice(html.indexOf('id="setting-schedule"'), html.indexOf('id="setting-focus"'));
  const rows = [...block.matchAll(/<(?:div|label) class="task-row[^"]*">([\s\S]*?)<\/(?:div|label)>(?=\s*(?:<!--[\s\S]*?-->\s*)?(?:<(?:div|label) class="task-row|<\/div>))/g)].map(m => m[1]);
  assert.equal(rows.length, 5, 'head, Find jobs, Gmail, Ready to send, Apply for me');
  const head = rows[0];
  assert.match(head, /class="mail-cell"[^>]*>E-mail me</);
  assert.equal([...block.matchAll(/data-mail-slot="app-matches"/g)].length, 1, 'one switch slot, on Find jobs');
  assert.match(block, /<span class="mail-cell" data-mail-slot="app-matches"><\/span>/, 'a slot is never hidden: a hidden cell leaves the grid and shifts Status left');
  assert.doesNotMatch(block, /is-mail/);
  for (const row of rows.slice(1)) assert.match(row, /class="mail-cell"/, 'every row keeps its cell, empty where it has no mail ');
});

test('every dropdown has the arrow 14 px in from the edge through one shared rule, a row\'s own `background` cannot erase it, and the language select does not get a second arrow (owner, 8 Nov 2026)', () => {
  const style = read('style.css');
  const rule = style.match(/select:not\(\[multiple\]\):not\(\[size\]\) \{([^}]*)\}/)?.[1] || '';
  assert.match(rule, /appearance: none/);
  assert.match(rule, /background-position: right 14px center/);
  assert.match(rule, /padding-inline-end: calc\(var\(--sp-6\) \+ var\(--sp-2\)\)/);   // 40 px, from the spacing tokens (the design-spacing ratchet counts a raw 40px)
  assert.match(style, /prefers-color-scheme: dark\) \{ select:not\(\[multiple\]\):not\(\[size\]\) \{ background-image/, 'the arrow is readable in dark too');
  assert.match(read('magic.css'), /\.language-select select:not\(\[multiple\]\):not\(\[size\]\) \{ background-image: none; \}/);
});

// The site's reason (13 Dec 2026): a person on the Free plan read "Our servers, your Mac can be off".
test('a schedule our servers would refuse says why; an unknown code still says that it does not run there', () => {
  assert.deepEqual(['', 'pro', 'day', 'consent'].map(code => refusedWords(code)),
    ['', 'With the computer off: only with Pro', 'With the computer off: today\'s forms are used up', 'With the computer off: not available now']);
});

test('the status under "On" is short: the place and the time, and the day only when it is not today (owner, 2 Jan 2027)', () => {
  const now = new Date(2027, 0, 2, 10, 0), at = (day, hour) => new Date(2027, 0, day, hour, 22);
  assert.deepEqual([shortWhen(at(2, 13), now), shortWhen(at(3, 7), now), shortWhen(null, now)], ['13:22', 'Tomorrow 07:22', '']);
  assert.equal(shortPlace(whereRuns('search', {hostedOn: true})), 'Our servers');
  assert.equal(shortPlace(whereRuns('search', {cloudRepo: 'me/jobs'})), 'GitHub');
  assert.match(shortPlace(whereRuns('mail', {})), /^This (Mac|PC)$/);
});
