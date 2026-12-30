// Guard: safety — a job held at a robot check moves to the app's own browser only as one copy: the store's mark (`opened_in_window`) and the hidden copy's close come before it is shown, never with less filled, at most 3 at once (lib/own-browser-jobs.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MAX_OPEN, createOwnBrowserJobs, filledCount} from '../../../lib/own-browser-jobs.js';

const FIELDS = n => ({snapshot: {fields: Array.from({length: n}, (_, i) => ({id: `f${i}`, label: `Question ${i}`, value: `answer ${i}`}))}, url: 'http://127.0.0.1:1/form'});
const item = id => ({id, url: `http://127.0.0.1:1/job/${id}`});

// A world of fakes: what happened, in order. `own`: how many fields the own browser's copy holds once filled; `hidden`: the hidden tab's.
function world({own = 3, hidden = 3, handOver = {ok: true}, opens = true, page = () => true, atCheck} = {}) {
  const said = [], browsers = new Map();
  const jobs = createOwnBrowserJobs({
    makeBrowser: id => {
      const browser = {
        open: async ({url, live}) => { said.push(`open ${id} ${live ? 'live' : 'dead'} ${url}`); if (!opens) throw new Error('refused'); return {}; },
        close: async () => { said.push(`close ${id}`); return true; },
        cdp: {send: async () => ({}), on: () => {}, off: () => {}},
      };
      browsers.set(id, browser);
      return browser;
    },
    readHidden: async id => { said.push(`read hidden ${id}`); return page() ? FIELDS(hidden) : null; },
    keep: (handoff, url) => { said.push(`keep ${url} ${filledCount(handoff)}`); },
    waitFilled: async (cdp, want) => { said.push(`wait ${want}`); return FIELDS(own); },
    handOver: async (id, reason) => { said.push(`hand over ${id} ${reason}`); return handOver; },
    port: 1, token: () => 't', log: () => {}, ...(atCheck ? {atCheck} : {}),
  });
  return {jobs, said, browsers};
}

test('the store\'s mark and the hidden copy\'s close come before the own copy is shown', async () => {
  const {jobs, said} = world();
  const answer = await jobs.start(item('a'));
  assert.equal(answer.state, 'shown');
  assert.deepEqual(said, ['read hidden a', 'keep http://127.0.0.1:1/job/a 3', 'open a live http://127.0.0.1:1/job/a#jobpilotto-fill=a', 'wait 3', 'hand over a opened_in_window']);
  assert.equal(jobs.shown('a'), true);
  assert.ok(jobs.cdpOf('a'), 'the live preview reads the own copy');
});

test('less filled than the hidden tab: nothing moves, the own copy closes and the person hears why', async () => {
  const {jobs, said} = world({own: 2, hidden: 3});
  const answer = await jobs.start(item('a'));
  assert.equal(answer.state, 'less');
  assert.ok(!said.some(line => line.startsWith('hand over')), 'the job is not marked: the hidden copy stays');
  assert.equal(said.at(-1), 'close a');
  assert.equal(jobs.shown('a'), false);
  assert.equal(jobs.cdpOf('a'), null);
});

test('a hand-over the store refuses (a press out, a Stop) shows nothing and closes the own copy', async () => {
  const {jobs, said} = world({handOver: {ok: false, why: 'sending'}});
  const answer = await jobs.start(item('a'));
  assert.equal(answer.state, 'refused-move');
  assert.equal(said.at(-1), 'close a');
  assert.equal(jobs.shown('a'), false);
});

test('at most 3 are open; the 4th waits and moves as soon as one ends', async () => {
  const {jobs, said} = world();
  for (const id of ['a', 'b', 'c']) assert.equal((await jobs.start(item(id))).state, 'shown');
  assert.equal(MAX_OPEN, 3);
  assert.equal((await jobs.start(item('d'))).state, 'waiting');
  assert.ok(!said.some(line => line.startsWith('open d')));
  assert.deepEqual(jobs.waiting(), ['d']);
  await jobs.end('b');
  assert.ok(said.includes('close b'));
  assert.ok(said.includes('open d live http://127.0.0.1:1/job/d#jobpilotto-fill=d'));
  assert.deepEqual(jobs.waiting(), []);
});

test('the same job is never opened twice', async () => {
  const {jobs, said} = world();
  await jobs.start(item('a'));
  assert.equal((await jobs.start(item('a'))).state, 'shown');
  assert.equal(said.filter(line => line.startsWith('open a')).length, 1);
});

test('the site refuses the own browser too: its copy closes before the person is pointed at Chrome', async () => {
  const {jobs, said} = world();
  await jobs.start(item('a'));
  await jobs.refused('a');
  assert.equal(said.at(-1), 'close a');
  assert.equal(jobs.shown('a'), false);
  assert.equal(jobs.stateOf('a'), 'refused');
});

test('a page that does not open is not marked and holds no place', async () => {
  const {jobs, said} = world({opens: false});
  assert.equal((await jobs.start(item('a'))).state, 'not-opened');
  assert.ok(!said.some(line => line.startsWith('hand over')));
  assert.equal(jobs.openCount(), 0);
});

// Why (CI run 52506752240, 29 Dec 2026): after a restart the drawer alone started a move with no hidden copy. It opened the employer's site with nobody pressing, and it ended after the person's Continue,
// marked the job as open in Jobadabra's browser and closed the form Continue had just filled.
test('a job at a check with no hidden copy opens nothing; once its copy is back it moves', async () => {
  let there = false;
  const {jobs, said} = world({page: () => there});
  assert.equal((await jobs.start(item('a'))).state, 'no-page');
  assert.ok(!said.some(line => /^(open|hand over)/.test(line)), said.join(', '));
  assert.equal(jobs.openCount(), 0, 'it holds no place');
  there = true;
  assert.equal((await jobs.start(item('a'))).state, 'shown');
});

test('a job already moved (after a restart) opens there again with no hidden copy', async () => {
  const {jobs} = world({page: () => false});
  assert.equal((await jobs.start({...item('a'), moved: true})).state, 'shown');
});

test('a job that left its check while the own copy filled (Continue pressed) is not handed over', async () => {
  let held = true;
  const {jobs, said} = world({atCheck: () => held});
  const moving = jobs.start(item('a'));
  held = false;
  assert.equal((await moving).state, 'left-check');
  assert.ok(!said.some(line => line.startsWith('hand over')), said.join(', '));
  assert.equal(said.at(-1), 'close a');
});

// The app's own wiring: the drawer's ask for the page of such a job starts no browser.
test('the drawer\'s ask after a restart, with the hidden copy gone, opens nothing', async () => {
  const {wireOwnBrowser} = await import('../../../lib/own-browser-wiring.js');
  const states = [], row = {url: 'https://jobs.example.com/o/a', background: {manualOverride: true, reason: 'captcha_runtime'}};
  const wired = wireOwnBrowser({folder: '/nowhere', record: () => row, controller: () => ({page: async () => null}), readHidden: async () => null, handoffOf: async () => null, port: 1, token: () => 't', log: (area, what, facts) => states.push(facts?.state || what)});
  try {
    assert.equal(await wired.page(async () => null)('a', {opening: true}), null);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(states, ['no-page']);
  } finally { wired.stop(); }
});

// Why (30 Dec 2026, the apply suite's bot-check restart step): the closed drawer and every Needs you row ask whether a page is there (livePage), and that ask moved the job, or opened the employer's site
// again after a restart, before any panel was opened (owner: it moves when its panel is opened).
test('asking whether a job has a page starts no browser; a moved one has a page to open', async () => {
  const {wireOwnBrowser} = await import('../../../lib/own-browser-wiring.js');
  const said = [], rows = {a: {url: 'https://jobs.example.com/o/a', background: {manualOverride: true, reason: 'captcha_runtime'}}, b: {url: 'https://jobs.example.com/o/b', background: {manualOverride: true, reason: 'opened_in_window'}}};
  const wired = wireOwnBrowser({folder: '/nowhere', record: id => rows[id], controller: () => ({page: async () => null}), readHidden: async () => null, handoffOf: async () => null, port: 1, token: () => 't', log: (area, what) => said.push(what)});
  try {
    const page = wired.page(async id => `held ${id}`);
    assert.equal(await page('a', {probe: true}), 'held a', 'a job at its check: the hidden copy\'s answer');
    assert.equal(await page('b', {probe: true}), 'own-browser:b', 'moved: its panel opens it there');
    assert.equal(await page('a'), 'held a', 'a read of the page (a field, a Send) moves nothing either');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(said, []);
  } finally { wired.stop(); }
});

test('filledCount counts only fields with a value', () => {
  assert.equal(filledCount({snapshot: {fields: [{id: 'a', value: 'x'}, {id: 'b', value: ''}, {id: 'c', type: 'radio', name: 'c', value: true, shown: 'Yes'}, {id: 'd'}]}}), 2);
  assert.equal(filledCount(null), 0);
});

test('the own copy\'s fill is read until it holds as much as the hidden tab, or stood still', async () => {
  const {waitFilled, movesToOwn} = await import('../../../lib/own-browser-wiring.js');
  let at = 0;
  const clock = {sleep: async ms => { at += ms; }, now: () => at};
  const growing = [1, 2, 3, 4].map(FIELDS); let reads = 0;
  const ended = {send: async () => ({result: {value: 'done'}})};   // the page says the fill ended (the mark: own-browser-wait.test.js)
  const done = await waitFilled(ended, 3, {handoffOf: async () => growing[Math.min(reads++, 3)], ...clock});
  assert.equal(filledCount(done), 3, 'stops as soon as it holds what the hidden tab held');
  reads = 0;
  const stuck = await waitFilled(ended, 5, {handoffOf: async () => FIELDS(2), ...clock});
  assert.equal(filledCount(stuck), 2, 'a fill that stood still ends with what it holds: the move is refused as less');
  assert.equal(movesToOwn({manualOverride: true, reason: 'captcha_runtime'}), true);
  for (const background of [{manualOverride: true, reason: 'opened_in_window'}, {manualOverride: true, reason: 'submission_outcome_unknown'}, {reason: 'captcha_runtime'}, null]) assert.equal(movesToOwn(background), false);
});

test('after a restart a job open in Jobadabra\'s browser opens there again, never after a Submit', async () => {
  const {reopensInOwn} = await import('../../../lib/own-browser-wiring.js');
  assert.equal(reopensInOwn({manualOverride: true, reason: 'opened_in_window'}), true);
  for (const background of [{manualOverride: true, reason: 'opened_in_window', submittedAt: 1}, {manualOverride: true, reason: 'opened_in_window', humanSubmittedAt: 1}, {manualOverride: true, reason: 'opened_in_browser'}, null]) assert.equal(reopensInOwn(background), false, JSON.stringify(background));
});

test('a sent or cancelled job\'s copy gives its place up; a Submit with no confirmation keeps its page', async () => {
  const {doneWith} = await import('../../../lib/own-browser-wiring.js');
  assert.equal(doneWith(null), true);
  assert.equal(doneWith({outcome: 'applied'}), true);
  assert.equal(doneWith({cancelling: true}), true);
  assert.equal(doneWith({background: {state: 'receipt_confirmed'}}), true);
  assert.equal(doneWith({background: {humanSubmittedAt: 1, state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}}), false, 'the person sees the form and answers "Was it sent?"');
  assert.equal(doneWith({background: {reason: 'opened_in_window'}}), false);
});
