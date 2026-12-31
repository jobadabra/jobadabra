// Guard: safety — a job held at a robot check moves to the app's own browser (lib/own-browser-jobs.js, own-browser-wiring.js) as one copy: our real extension fills it there from the job's
// answers beside another site's frame (every check is one) and code never presses into it; the job is handed over (`opened_in_window`, which closes the hidden copy) before the copy is shown, and
// a copy that holds less than the hidden tab is closed and never shown. A made-up person; the practice pages are this test's own; nothing presses Submit.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {handoffOver} from '../../lib/live-view-handlers.js';
import {MOVED, createOwnBrowserJobs, filledCount} from '../../lib/own-browser-jobs.js';
import {waitFilled} from '../../lib/own-browser-wiring.js';
import {createPageBrowser} from '../../lib/page-browser/index.js';
import {keepForJob, take} from '../../lib/ready-handoff.js';
import {sessionTabUrl} from '../../lib/session-tab.js';
import {createStandIn} from '../../ready-fill/stand-in.mjs';
import {CLOSE_MS, at, capOf, clocked} from '../../e2e/lib/test-clock.mjs';
import {pollUntil} from '../../e2e/lib/wait-on-state.mjs';
import {needsElectron} from '../../test/needs-electron.js';
import {PDF, PERSON, own, practiceExtension, practiceSite} from './page-browser-site.js';

// What the hidden tab held when the check stopped it: `n` filled fields.
const hiddenWith = n => ({url: 'http://127.0.0.1:1/form', snapshot: {fields: Array.from({length: n}, (_, i) => ({id: `h${i}`, label: `Question ${i}`, value: `answer ${i}`}))}});

// The hidden tab's hand-off as live.mjs reads it: its page's own address, with the session's fill mark, and its filled fields.
const hiddenOn = url => ({url: sessionTabUrl(url, 'practice'), snapshot: {fields: ['first_name', 'last_name', 'email'].map(id => ({id, type: 'text', label: id, value: `kept ${id}`})), files: []}});

const TEST_MS = 90_000, options = {...needsElectron, timeout: TEST_MS + CLOSE_MS + 5000};   // the clock ends a hung test with its stage named; node's own timeout is the backstop

/** One move of the practice job held at a check, the hidden tab holding `hidden` fields (or, `handoff`: its real hand-off, kept as the app keeps it and asked for by the own copy). -> what happened, in order, and what the site saw. */
async function moveWith(hidden, {handoff, judgeMs = 0} = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-own-move-')), site = await practiceSite(), url = site.at('with-frame'), notes = [], said = [];
  const answer = () => ({answers: [], usd: 0});
  const standIn = await createStandIn({contact: PERSON, jobs: [{id: 'practice', url, title: 'Practice Engineer', company: 'Practice Company', kit: {answers: []}, cv: PDF}]}, {...(handoff && {routes: {'/extension/ready-handoff': body => ({handoff: take(body.url, url)})}}), answer, pageKind: async () => { await new Promise(resolve => setTimeout(resolve, judgeMs)); return {role: 'form', kind: 'form'}; }, log: (...line) => notes.push(JSON.stringify(line).slice(0, 300))});
  const browsers = [];
  const jobs = createOwnBrowserJobs({
    makeBrowser: () => { const browser = createPageBrowser({folder: path.join(folder, 'browser'), ...own(), extensionFrom: practiceExtension(path.join(folder, 'extension')), log: (...line) => notes.push(JSON.stringify(line).slice(0, 300))}); browsers.push(browser); return browser; },
    readHidden: async () => (handoff ? handoff(url) : hiddenWith(hidden)), keep: handoff ? keepForJob : () => said.push('kept'),
    waitFilled: async (cdp, want) => { const got = await waitFilled(cdp, want, {handoffOf: handoffOver}); said.push(`filled ${filledCount(got)} of ${want}`); return got; },
    handOver: async (id, reason) => { said.push(`hand over ${reason}, shown: ${jobs.shown(id)}`); return {ok: true}; },
    port: standIn.port, token: () => 'night',
  });
  try {
    const answered = await jobs.start({id: 'practice', url});
    // Why (31 Dec 2026, CI run of #5494): the page reports its values every 200 ms, so the report read at once could be from before the fill (name and e-mail empty on a filled copy).
    if (answered.state === 'shown') {
      at('the page reports the filled values');
      const {value} = await pollUntil(() => site.seen.state, state => Boolean(state?.first && state?.email), {capMs: capOf(TEST_MS), tickMs: 100, what: 'the page reporting name and e-mail'});
      assert.ok(value?.first && value?.email, `the page never reported the filled name and e-mail: ${JSON.stringify(value)}`);
    }
    return {answered, said, seen: {...site.seen}, shown: jobs.shown('practice'), cdp: jobs.cdpOf('practice'), refused: jobs.shown('practice') ? (await browsers[0].state()).refused : [], notes,
      readAgain: () => handoffOver(jobs.cdpOf('practice')), end: () => jobs.end('practice')};
  } finally {
    if (!jobs.shown('practice')) await jobs.end('practice');
    standIn.close?.(); site.close();
    if (!jobs.shown('practice')) fs.rmSync(folder, {recursive: true, force: true, maxRetries: 5});
  }
}

test('a job held at a check moves as one copy: filled there beside the check, handed over, then shown', options, clocked(TEST_MS, async () => {
  const moved = await moveWith(3);
  try {
    const why = `${JSON.stringify([moved.answered, moved.said, moved.seen])}\n${moved.notes.slice(-25).join('\n')}`;
    assert.equal(moved.answered.state, 'shown', why);
    assert.deepEqual([moved.seen.state?.first, moved.seen.state?.email], ['Alex', 'alex@example.com'], 'our extension filled it from the job\'s answers');
    const filled = moved.said.find(line => line.startsWith('filled'));
    assert.ok(filled && Number(filled.split(' ')[1]) >= 3, why);
    assert.deepEqual(moved.said.at(-1), `hand over ${MOVED}, shown: false`, 'the job is handed over before its copy is shown');
    assert.equal(moved.shown, true);
    assert.ok(moved.cdp, 'the live preview reads the own copy');
    assert.equal(moved.seen.framePressed, 0, 'code pressed into the check\'s frame');
    assert.equal(moved.seen.sent, 0, 'nothing may press Submit');
    // The check not solved: the person closes the drawer (the view lets go; the page stays) and opens it again later: the same form with the same answers, never a fresh start.
    const before = await moved.readAgain();
    await new Promise(resolve => setTimeout(resolve, 2000));
    const after = await moved.readAgain(), values = handoff => (handoff.snapshot?.fields || []).map(field => [field.id || field.name, field.value]);
    assert.deepEqual(values(after), values(before));
    assert.ok(filledCount(after) >= 3);
  } finally { await moved.end(); }
}));

// Why (CI run 52464282434, 29 Dec 2026): (the test runs on the measured clock, so a hang names its stage) the hidden tab's hand-off names the page it was on, most often the very address the own copy opens. The extension "moved" the tab there, which is no load
// for an address with a fill mark, so no fill ever began and the move ended "less: want 3, got 0".
test('a hand-off that names the address the own copy already shows still fills it', options, clocked(TEST_MS, async () => {
  const moved = await moveWith(0, {handoff: hiddenOn});
  try {
    const why = `${JSON.stringify([moved.answered, moved.said, moved.seen])}\n${moved.notes.slice(-25).join('\n')}`;
    assert.equal(moved.answered.state, 'shown', why);
    assert.equal(moved.seen.sent, 0);
  } finally { await moved.end(); }
}));

// Why (beta of 30 Dec 2026, run 52770276216): (the test runs on the measured clock, so a hang names its stage) on slow Macs the move ended "less". Nothing is filled until the page has loaded and the AI has said what it is (a first visit: 5-25 s),
// and 9 s of that read as a fill that stood still.
test('a page that is slow to be judged still moves: the wait is for the fill, not for a clock', options, clocked(TEST_MS, async () => {
  const moved = await moveWith(3, {judgeMs: 15000});
  try {
    const why = `${JSON.stringify([moved.answered, moved.said, moved.seen])}\n${moved.notes.slice(-25).join('\n')}`;
    assert.equal(moved.answered.state, 'shown', why);
    assert.equal(moved.seen.sent, 0);
  } finally { await moved.end(); }
}));

test('a copy that holds less than the hidden tab is never shown and the job is not handed over', options, clocked(TEST_MS, async () => {
  const moved = await moveWith(40);
  const why = JSON.stringify([moved.answered, moved.said]);
  assert.equal(moved.answered.state, 'less', why);
  assert.ok(!moved.said.some(line => line.startsWith('hand over')), why);
  assert.equal(moved.shown, false);
  assert.equal(moved.seen.sent, 0);
}));
