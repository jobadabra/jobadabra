// "Find jobs" is one run: the first run lists jobs in seconds (the slice first), a later one searches as before, and the employer finder closes it when due.
import test from 'node:test';
import assert from 'node:assert/strict';
import {SCOUT_SHARE_S, scoutDue, searchSteps} from '../../../lib/search-steps.js';
import {SEARCH_BUDGET_S} from '../../../lib/pipeline-args.js';
import {runWarned} from '../../../renderer/run-status.js';

const storage = (settings = {}) => ({settings: () => ({aiEngine: 'cli', ...settings}), saveSettings: patch => Object.assign(settings, patch), secret: () => ''});
const commands = async (settings, trigger) => {
  const seen = [];
  await searchSteps(storage(settings), () => {}, 'run', trigger, async (_storage, args) => { seen.push(args.slice(0, 2).join(' ') + (args.includes('--first-jobs') ? ' --first-jobs' : '') + (args.includes('today') ? ' today' : '')); return {code: 0, result: {}}; });
  return seen;
};

test('the first run is one search (the slice first, the job boards inside it), then grows the sources', async () => {
  // Why (11 Nov 2026, owner: "I approve. Move ahead." on "first search as one process, dead steps deleted"): the job boards' own step and the
  // scoring of their jobs came after the search; in 16 of 22 first searches (search-personas runs 43088269080, 43103313269) they had no time and only
  // printed "Time is up", in the other 6 they read no board and scored no job. The boards are read in the search's own lane (src/sources/boards_first.py Beside).
  const seen = await commands({lastScoutAt: undefined}, 'first');
  assert.deepEqual(seen, ['src daily --first-jobs', 'src scout'], 'the engine goes first, and no step of its own for the job boards follows it');
});

test('a later press is one search, and runs the finder only when none ran today', async () => {
  const now = Date.now();
  const stale = await commands({lastScoutAt: new Date(now - 2 * 86400000).toISOString()}, 'you');
  assert.deepEqual(stale, ['src daily', 'src scout'], 'the job boards are read inside the search (search-steps-beside.test.js)');
  assert.equal(stale.at(-1), 'src scout');
  const fresh = await commands({lastScoutAt: new Date(now - 3600000).toISOString()}, 'you');
  assert.ok(!fresh.includes('src scout'));
});

// Owner, 12 Dec 2026: "should we have More employers as a separate action/task? Shouldn't it happen inside Find jobs or in the background without informing the user?"
test('the finder has no run of its own: a scheduled search carries it for an install that had it on a schedule, at that pace; GitHub never does', () => {
  const ago = hours => new Date(Date.now() - hours * 3600000).toISOString();   // clock: relative the finder's pace is counted from now
  assert.equal(scoutDue({}, 'schedule'), false, 'a new install: off, the shared employer list covers it');
  assert.equal(scoutDue({schedule: {scout: 'daily'}, lastScoutAt: ago(25)}, 'schedule'), true);
  assert.equal(scoutDue({schedule: {scout: 'daily'}, lastScoutAt: ago(23)}, 'schedule'), false);
  assert.equal(scoutDue({schedule: {scout: 'weekly'}, lastScoutAt: ago(48)}, 'schedule'), false);
  assert.equal(scoutDue({schedule: {scout: 'weekly'}, lastScoutAt: ago(169)}, 'schedule'), true);
  assert.equal(scoutDue({cloud: {repo: 'x/y'}}, 'you'), false);
  assert.equal(scoutDue({}, 'first'), true);
});

// One deadline for the whole press (owner, 26 Oct 2026: "A find jobs session should take at most 3min"): the 06:21 press took 269 s, discover
// 177 s with no clock before daily's own 3 minutes. Each step here takes the seconds `spend` gives it on a fake clock.
const press = async (settings, trigger, spend = {}) => {
  let clock = Date.parse('2026-10-26T06:21:11Z');
  const calls = [], lines = [];
  await searchSteps(storage(settings), line => lines.push(line), 'run', trigger, async (_storage, args, _onLine, env) => {
    const step = args[1] + (args.includes('--first-jobs') ? ' --first-jobs' : '');
    calls.push({step, args, env});
    clock += (spend[step] ?? spend[args[1]] ?? 0) * 1000;
    return {code: 0, result: {}};
  }, {now: () => clock});
  return {calls, lines: lines.join('\n'), settings};
};
const flag = (args, name) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : undefined);
const stale = () => new Date(Date.now() - 2 * 86400000).toISOString();
const justNow = () => new Date().toISOString();   // clock: relative the step compares "today" with a stamp made a moment ago, whenever this runs

test('every step of one press counts from the press: one 3-minute deadline', async () => {
  for (const trigger of ['first', 'you']) {
    const {calls} = await press({lastScoutAt: undefined}, trigger);
    const at = new Set(calls.map(c => c.env?.JOBADABRA_SEARCH_AT));
    assert.equal(at.size, 1, `${trigger}: every step gets the same press time`);
    assert.equal(Number([...at][0]), Date.parse('2026-10-26T06:21:11Z') / 1000);
    for (const {step, args} of calls) assert.ok(flag(args, '--budget') > 0 && flag(args, '--budget') <= SEARCH_BUDGET_S, `${trigger}: ${step} has the press's clock`);
  }
});

test('the scout keeps its share when due, gets what is left, and waits (still due) when nothing is left', async () => {
  const {calls} = await press({lastScoutAt: stale()}, 'you', {daily: 140});
  assert.equal(flag(calls.find(c => c.step === 'daily').args, '--budget'), SEARCH_BUDGET_S - SCOUT_SHARE_S, 'daily leaves the scout its share');
  assert.equal(flag(calls.find(c => c.step === 'scout').args, '--budget'), 40, 'the scout gets what is left of the 3 minutes');
  const fresh = await press({lastScoutAt: new Date().toISOString()}, 'you');
  assert.equal(flag(fresh.calls.find(c => c.step === 'daily').args, '--budget'), SEARCH_BUDGET_S, 'no scout due: daily has the whole press');
  const before = stale();
  const late = await press({lastScoutAt: before}, 'you', {daily: 175});
  assert.ok(!late.calls.some(c => c.step === 'scout'), 'no scout with 5 s left');
  assert.equal(late.settings.lastScoutAt, before, 'still due: the next press runs it');
  assert.match(late.lines, /^⏱ Time is up \(2 min 55 s\) for searching wider: it waits for the next search$/m);
});

test('a first run that ended whole in its time is not cut short by steps that never start', async () => {
  const whole = await press({lastScoutAt: undefined}, 'first', {'daily --first-jobs': 178});
  assert.deepEqual(whole.calls.map(c => c.step), ['daily --first-jobs']);
  assert.doesNotMatch(whole.lines, /for job boards: it waits|scoring the job boards' jobs/, 'no step of the job boards after the search');
  assert.match(whole.lines, /^⏱ Time is up \(2 min 58 s\) for searching wider: it waits for the next search$/m, 'the employer finder still says when it had no time');
});

// The app ends every step at the press's 180 s (27 Oct 2026, main's search check: persona 4 pressed for 181 s). The engine's own clock is only asked
// (src/time_budget.py); a step that forgot to ask is ended here. Each step is told how long it may still run, on the press's clock.
test('every step is ended at the press\'s 180 s, whatever the engine does with its clock', async () => {
  let clock = Date.parse('2026-10-27T10:00:00Z');
  const seen = [];
  const lines = [];
  await searchSteps(storage({lastScoutAt: stale()}), line => lines.push(line), 'run', 'you', async (_storage, args, _onLine, _env, opts = {}) => {
    seen.push({step: args[1], stopAfterMs: opts.stopAfterMs});
    clock += args[1] === 'daily' ? 50000 : 0;
    return {code: 0, result: {}, endedByTime: args[1] === 'daily'};
  }, {now: () => clock});
  assert.deepEqual(seen.map(s => s.step), ['daily', 'scout']);
  assert.equal(seen[0].stopAfterMs, 175000, 'the search may run until the press\'s end, less the stop margin');
  assert.equal(seen[1].stopAfterMs, 125000, 'the scout has what is left: 180 s minus the 5 s stop margin and the 50 s gone');
  assert.match(lines.join('\n'), /^⏱ Time is up \(.*\) for the search: what it has not reached waits for the next search$/m);
});

// #3108 (a tester on 0.9.2: a Find jobs run that stopped at the time limit showed green "Completed" and "No jobs added to your list"): the press knows it ended by time,
// so it says so once, in what it returns; the run record keeps it and every card only draws it.
test('a press that ended by time returns that verdict; one that reached every stage does not', async () => {
  const play = endedByTime => searchSteps(storage({lastScoutAt: justNow()}), () => {}, 'run', 'you', async (_storage, args) => ({code: 0, result: {}, endedByTime: endedByTime && args[1] === 'daily'}));
  assert.equal((await play(true)).endedByTime, true, 'the search step hit the limit');
  assert.equal((await play(false)).endedByTime, false, 'positive control: the same steps with time to spare');
});

// The engine stops itself at its budget and exits 0 (src/time_budget.py `later`: every line about work left over starts with "⏱ "), usually before the press's hard stop at 175 s:
// that is the common way a run is cut, so the verdict reads that mark too. The employer finder is an add-on: its own stop does not make the search Partial.
test('the engine\'s own "⏱" stop line makes the press Partial, with no hard kill', async () => {
  const engineStops = async (_storage, args, onLine) => { if (args[1] === 'daily') onLine('⏱ Time is up (2 min 58 s) for employer sites: 12 sites wait for the next search'); return {code: 0, result: {}, endedByTime: false}; };
  assert.equal((await searchSteps(storage({lastScoutAt: justNow()}), () => {}, 'run', 'you', engineStops)).endedByTime, true);
  const quiet = async () => ({code: 0, result: {}, endedByTime: false});
  assert.equal((await searchSteps(storage({lastScoutAt: justNow()}), () => {}, 'run', 'you', quiet)).endedByTime, false, 'positive control: the same steps without that line');
});

test('the finder inside Find jobs is quiet: no history row, no message, its warnings are details of the log, and the run says only how many employers it found', async () => {
  const lines = [];
  let args = null;
  const play = found => searchSteps(storage({lastScoutAt: stale()}), line => lines.push(line), 'run', 'you', async (_storage, given, onLine) => {
    if (given[1] !== 'scout') return {code: 0, result: {}};
    args = given;
    for (const line of ['Scout: checked 6 of 15: Acme', 'Warning: Wikidata companies in Switzerland skipped (HTTPError: HTTP Error 500)', 'AI limit reached: 1280 item(s) not judged', ...(found ? [`New employers to watch: ${found}`] : [])]) onLine(line);
    return {code: 0, result: {}};
  });
  assert.equal((await play(12)).newEmployers, 12);
  assert.ok(args.includes('--in-search') && !args.includes('--send') && !args.includes('--log-run'), args.join(' '));
  assert.ok(lines.some(line => line.includes('Wikidata companies in Switzerland')), 'the log keeps what went wrong, for us');
  assert.ok(lines.includes('Scout: checked 6 of 15: Acme'), 'its progress still moves the bar');
  assert.equal(runWarned({kind: 'search', ok: true, log: lines}), false, 'the search is not "with warnings" for it');
  assert.equal(runWarned({kind: 'search', ok: true, log: ['Warning: Notion is busy']}), true, 'positive control: the search\'s own warning still counts');
  assert.equal((await play(0)).newEmployers, 0);
  const without = await searchSteps(storage({lastScoutAt: justNow()}), () => {}, 'run', 'you', async () => ({code: 0, result: {}}));
  assert.equal(without.newEmployers, undefined, 'it did not run: the record does not say it did');
});

test('the employer finder running out of time does not make a whole search Partial', async () => {
  const scoutStops = async (_storage, args, onLine) => {
    if (args[1] !== 'scout') return {code: 0, result: {}, endedByTime: false};
    onLine('⏱ Time is up (2 min 59 s) for searching wider: 3 employers wait for the next search');
    return {code: 0, result: {}, endedByTime: true};   // hard-stopped too
  };
  const done = await searchSteps(storage({lastScoutAt: stale()}), () => {}, 'run', 'you', scoutStops);
  assert.equal(done.endedByTime, false);
});

// Gitar on #3154: only the engine's own ran-out-of-time lines count. Its batch-plan line ("⏱ This refresh scores 40 of 90 …", src/time_budget.py) and the scoring backlog line
// ("⏱ 3 found job(s) wait for the next refresh …", src/daily_search_scoring.py) also start with the mark, and a search that finishes early with them is not Partial.
test('the engine\'s plan and backlog lines do not make a search Partial; its "no time left" and "still open at the run\'s time" lines do', async () => {
  const says = line => searchSteps(storage({lastScoutAt: justNow()}), () => {}, 'run', 'you', async (_storage, args, onLine) => { if (args[1] === 'daily') onLine(line); return {code: 0, result: {}, endedByTime: false}; });
  assert.equal((await says('⏱ This refresh scores 40 of 90 jobs (about 2 s each, to finish in about 80 s)')).endedByTime, false);
  assert.equal((await says('⏱ 3 found job(s) wait for the next refresh, to be scored (best places and closest jobs first)')).endedByTime, false);
  assert.equal((await says('⏱ No time left in this refresh to score any: 12 jobs wait for the next one')).endedByTime, true);
  assert.equal((await says('⏱ 12 site read(s) still open at the run\'s time: the next search reads those sites')).endedByTime, true);
  assert.equal((await says('⏱ 1 task(s) still running at the run\'s time (a call in flight or a pooled read): the next search redoes that work')).endedByTime, true);
  assert.equal((await says('⏱ Time is up for this refresh: 4 titles left for the next one (it stops at 3 min)')).endedByTime, true);
});
