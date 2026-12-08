// One meaning of "new" on the Jobs screen: the header and the bottom bar say what the last search added and how many are strong matches; the New strong matches card counts those, and its click lists exactly them.
// Why (owner, 8 Dec 2026): one screen read "0 new matches" (header), "0 New (last run)" (card) and "22 new jobs" (bottom bar) for the same run at 2:19 AM.
// The owner's scenario: the run added 22, only the best rows are loaded, and none of the new ones is a strong match (70+, never cut by the engine).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();   // the imported pages own background clocks
install();
const doc = globalThis.document, found = doc.getElementById.bind(doc);
doc.getElementById = id => {
  let node = found(id);
  if (!node) { node = doc.createElement('div'); node.id = id; doc.body.append(node); }
  return node;
};
const status = doc.getElementById('search-status');
status.append(doc.createElement('b'), doc.createElement('small'));
const warnIcon = doc.createElement('span');   // the run drawer's warnings box draws its icon into this child
warnIcon.className = 'ap-warn-icon';
doc.getElementById('activity-warnings').append(warnIcon);
for (const kind of ['fresh', 'applied', 'interviews', 'total']) { const card = doc.createElement('button'); card.dataset.stat = kind; doc.body.append(card); }
globalThis.window.dispatchEvent = () => true;
doc.hasFocus ??= () => false;
globalThis.matchMedia ??= () => ({matches: false});
const Node = Object.getPrototypeOf(doc.createElement('div'));
if (!('childNodes' in Node)) Object.defineProperty(Node, 'childNodes', {get() { return this.children; }});   // the run card counts its parts
globalThis.Event ??= class { constructor(type) { this.type = type; } };

const START = '2026-12-08T01:10:00Z', END = '2026-12-08T01:19:00Z';
const lastRun = {id: 1, kind: 'search', ok: true, new: 22, startedAt: START, endedAt: END, trigger: 'schedule', where: 'mac'};
const runs = {running: null, lastSearchAt: END, runs: [lastRun], queued: [], historyLoaded: true};
globalThis.window.pilot = new Proxy({}, {get: (_, name) => (name === 'runs' ? async () => runs : async () => null)});

const {shared} = await import('../../../renderer/pages/shared.js');
shared.state = {settings: {}, secrets: {}};
const {jobsState} = await import('../../../renderer/pages/jobs-state.js');
const {showJobsData} = await import('../../../renderer/pages/jobs.js');
const {showSearchStatus} = await import('../../../renderer/pages/activity-basics.js');
const {renderActivity} = await import('../../../renderer/pages/activity-render.js');
const {renderJobs} = await import('../../../renderer/pages/jobs-render.js');
const {lastRunNew, byStat, matchSplit, jobCounts} = await import('../../../renderer/jobs-view.js');
const {noticeEntries} = await import('../../../renderer/jobs-notices.js');
const $ = id => doc.getElementById(id);

const row = (i, fit, seen) => ({url: `https://jobs.example.test/${i}`, title: `Role ${i}`, company: `Company ${i}`, location: 'Geneva', status: 'unreviewed', fit, first_seen_at: seen, skills: []});
// Loaded: older good fits, plus two of the run's 22 that scored low (the other 20 fell below the cut).
const jobs = [row(1, 85, '2026-12-01T08:00:00Z'), row(2, 72, '2026-12-02T08:00:00Z'), row(3, 30, '2026-12-08T01:12:00Z'), row(4, 41, '2026-12-08T01:15:00Z')];

function drawAll() {
  shared.state = {settings: {}, secrets: {}};
  jobsState.lastRuns = runs;
  showJobsData({jobs, total: 300});
  renderActivity(runs);
  return showSearchStatus();
}

// The header keeps only "22 added" (owner, 8 Dec 2026: "Keep only: 1,657 new this week · ● checked 2:19 AM · 22 added"; the strong matches are on the card).
test('the header, the New card and the bottom bar give one count: what the run added, then its strong matches', async () => {
  await drawAll();
  assert.deepEqual(lastRunNew(runs, jobs), {added: 22, strong: 0});
  assert.equal($('stat-fresh').textContent, '0', 'the New strong matches card');
  assert.match(status.querySelector('b').textContent, /· 22 added$/, 'the header line: what the run added, no strong matches');
  assert.match($('activity-step').textContent, /· 22 added · 0 strong matches$/, 'the bottom bar');
  assert.match(doc.querySelector('[data-stat="fresh"]').title, /22 added · 0 strong matches/, 'the card says the split on hover');
});

test('a strong match among the new rows counts in all three, and the card lists exactly it', async () => {
  jobs.push(row(5, 78, '2026-12-08T01:16:00Z'), row(6, 69, '2026-12-08T01:17:00Z'));
  try {
    await drawAll();
    assert.match(status.querySelector('b').textContent, /· 22 added$/);
    assert.match($('activity-step').textContent, /22 added · 1 strong match$/);
    assert.equal($('stat-fresh').textContent, '1');
    assert.deepEqual(byStat(jobs, 'fresh', Date.parse(END), START).map(each => each.fit), [78], 'the card\'s click: its one row, 69 is not strong');
  } finally { jobs.splice(4); }
});

test('before the list is loaded the strong matches are not guessed', () => {
  assert.deepEqual(lastRunNew(runs, []), {added: 22, strong: null});
  assert.equal(lastRunNew({runs: []}, jobs), null, 'no search known');
  assert.deepEqual(lastRunNew({runs: [{...lastRun, new: null}]}, jobs), {added: 2, strong: 0}, 'a run with no count: the loaded rows it added');
});

test('the list bar\'s parts add up to Total matches, and the notice counts the same jobs not scored', () => {
  // Why (owner, 8 Dec 2026): "150 + 54 = 204 but Show 203 more"; the unscored job among the shown rows was counted on both sides.
  const loaded = [...jobs, row(7, null, '2026-12-08T01:18:00Z'), {...row(8, null, '2026-12-08T01:18:00Z'), place_unclear: true}];
  const data = {jobs: loaded, total: loaded.length + 3860, scored_beyond: 460, unscored_beyond: 3400};
  const split = matchSplit(data, loaded), total = jobCounts(data).total;
  assert.deepEqual(split, {strong: 2, below: 462, unscored: 3402});
  assert.equal(split.strong + split.below + split.unscored, total, 'strong + below + not scored = Total matches');
  jobsState.lastJobsData = data; shared.allJobs = loaded; jobsState.filters = ['all']; jobsState.statFilter = null;
  jobsState.jobsLoading = false; $('sort-by').value = 'best'; $('filter-text').value = '';
  renderJobs();
  assert.match($('jobs-count').textContent, /^Showing \d+ of 3,?866 · 2 strong, 462 below strong match, 3,?402 not scored$/);
  assert.match(noticeEntries().find(each => each.kind === 'unscored')?.title || '', /^3,?402 jobs are not scored yet/, 'the notice: the same count');
});

test('no search known: the New strong matches card keeps its "–", never a made-up 0', () => {
  $('stat-fresh').textContent = '–';
  shared.state = {settings: {}, secrets: {}};
  jobsState.lastRuns = null;
  showJobsData({jobs, total: jobs.length});
  assert.equal($('stat-fresh').textContent, '–');
});

// Why (owner, 8 Dec 2026): the header held 8 facts. "4288 matches" is the Total card, "7 hidden" belongs in the list bar, "6 waiting" is a hint on Find jobs.
test('the header line says only what is new this week; hidden goes to the list bar, waiting to Find jobs', () => {
  shared.state = {settings: {}, secrets: {}};
  jobsState.lastRuns = runs; jobsState.filters = ['all']; jobsState.statFilter = null; jobsState.jobsLoading = false;
  showJobsData({jobs, total: 4288, filtered: 7, waiting: 6});
  const line = $('jobs-stats').textContent;
  assert.doesNotMatch(line, /4,?288|matches|hidden|waiting/, line);
  renderJobs();
  assert.match($('jobs-count').textContent, / · 7 hidden$/, 'the list bar says how many the filters hide');
  assert.match($('refresh').querySelector('.find-waiting')?.textContent || '', /^6 waiting$/, 'a small hint on Find jobs');
  assert.match($('refresh').querySelector('.find-waiting').title, /6/);
  showJobsData({jobs, total: 4288});
  assert.equal($('refresh').querySelector('.find-waiting'), null, 'nothing waiting: no hint');
  renderJobs();
  assert.doesNotMatch($('jobs-count').textContent, /hidden/);
});
