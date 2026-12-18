/* global document, window */
// "Check apply readiness" (once "See which jobs can apply automatically") while it runs, layer 2 (#3519): the demo window on fictional jobs whose form read is held by the test, so every press follows a state, never a delay.
// The owner's scenario (7 Nov 2026, two screenshots): press Check 10 jobs -> an empty grey bar, no words, an inline Cancel AND Close AND a greyed Check, the number still an input.
// Expected: at once "1 of N" with the bar, the job on its own line (13 Dec 2026, owner: "it's a bit too crowded the content": one muted line in place of the explanation and the number) and its step with that step's seconds (8 Nov 2026, owner chose "A: fix the end + steps"), a bar that moves, ONE footer (Close + Stop), the count read-only; Stop says it is stopping; afterwards the idle dialog is back.
// The read is the page's own `runTriage` fed a held read (the preload bridge is frozen, so a test cannot replace window.pilot.triageRead); Stop is the real wired button.
// Every wait has a cap (hang guard, named by what it waited for): eleven of 15 s and two of 5 s (a step redraws the line at once) stay inside the window's 180 s timeout, so a stall is reported by stage, not by a killed launch.
// Job: serve stored answers
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const COMPANIES = ['Alder Works', 'Birch Labs', 'Cedar Group'];
const JOBS = COMPANIES.map((company, index) => ({id: index + 1, code: `r${index + 1}`, title: `Running Engineer ${index + 1}`, company, stage: null, location: 'Zurich', work_mode: 'Hybrid',
  url: `https://jobs.triage-running.example/roles/${index + 1}`, posted_at: '2099-01-01', first_seen_at: '2099-01-01', status: 'unreviewed', fit: 90 - index, reason: 'A fictional match.', rank: 100 - index, skills: []}));
let screen;

before(() => {
  if (needsElectron.skip) return;
  screen = probeWindow({settings: {demoBrowser: 'none'}, files: {'jobs.json': {jobs: JOBS, total: JOBS.length, filtered: JOBS.length}}, timeout: 180000, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu', 15000);
    await kit.go('jobs');
    await kit.until(() => (window.__jp.shared.allJobs || []).length >= 3, 'the three jobs to be listed', 15000);
    const {runTriage, heardStep} = await import('./pages/jobs-triage.js');
    const shown = element => !!element && !element.hidden && element.offsetParent !== null;
    const look = () => {
      const dialog = document.getElementById('triage-dialog'), field = document.getElementById('triage-n');
      return {
        footer: [...dialog.querySelectorAll('.dialog-foot button')].filter(shown).map(button => button.textContent.trim()),
        inline: [...dialog.querySelectorAll('#triage-progress button')].filter(shown).length,
        elapsed: document.getElementById('triage-elapsed').textContent.trim(), results: [...document.querySelectorAll('#triage-results li')].map(li => li.textContent.trim()), seen: document.getElementById('triage-seen').textContent.trim(), scope: document.getElementById('triage-count').textContent.trim(), lead: shown(document.getElementById('triage-lead')), choice: shown(document.getElementById('triage-choice')), browser: shown(document.getElementById('triage-browser')),
        words: shown(document.getElementById('triage-progress')) ? document.getElementById('triage-job').textContent.trim() : '',
        width: document.getElementById('triage-bar').style.width, sliding: document.querySelector('#triage-progress .bar')?.classList.contains('is-sliding') === true,
        fieldLocked: field.disabled || field.readOnly, stopDisabled: document.getElementById('triage-cancel').disabled,
        count: shown(document.getElementById('triage-count')),
      };
    };
    document.getElementById('triage-open').click();
    await kit.until(() => document.getElementById('triage-dialog').open, 'the popup', 15000);
    await kit.until(() => document.getElementById('triage-start').textContent.trim() === 'Check 3 jobs', 'the popup to offer Check 3 jobs', 15000);
    const idle = look();
    const jobs = (window.__jp.shared.allJobs || []).slice(0, 3), gates = new Map();
    const read = job => new Promise(release => gates.set(job.url, release));
    const run = runTriage(jobs, read);
    const first = await kit.until(() => { const now = look(); return now.words ? now : ''; }, 'words on the progress while the first read is held', 15000);
    // The owner's case: the first read is still held and the dialog must still change by itself (the seconds), not only when a read ends.
    const ticked = await kit.until(() => { const now = look(); return now.elapsed !== first.elapsed ? now : ''; }, 'the seconds to move while the first read is held', 15000);
    // The read's steps as the app sends them (lib/triage-reader.js onStep): each one changes the line at once and restarts its seconds; another job's step changes nothing.
    heardStep({url: jobs[0].url, step: 'browser'});
    const startup = look();
    heardStep({url: jobs[0].url, step: 'queued'});
    const queued = look();
    document.getElementById('triage-close').click();
    const resume = document.getElementById('triage-resume');
    const resumeLabel = shown(resume) ? resume.textContent.trim() : '';
    resume.click();
    const resumed = document.getElementById('triage-dialog').open && look().elapsed.startsWith('Waiting for the browser');
    const opened = heardStep({url: jobs[0].url, step: 'opening'});
    const opening = await kit.until(() => { const now = look(); return now.elapsed.startsWith('Opening the page') ? now : ''; }, 'the opening step on the line', 5000);
    const foreign = heardStep({url: jobs[1].url, step: 'looking'}), unknown = heardStep({url: jobs[0].url, step: 'dancing'});
    const otherQuery = heardStep({url: `${jobs[0].url}?id=2`, step: 'pressing'});   // another address is another job, even on the same path
    heardStep({url: jobs[0].url, step: 'pressing'});
    const pressing = await kit.until(() => { const now = look(); return now.elapsed.startsWith('Pressing Apply') ? now : ''; }, 'the Apply press on the line', 5000);
    const steps = {startup, queued, resumeLabel, resumed, opened, opening, foreign, unknown, otherQuery, pressing};
    gates.get(jobs[0].url)({eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: true});
    const second = await kit.until(() => { const now = look(); return now.seen === '2 of 3' ? now : ''; }, 'the second job to be named while its read is held', 15000);
    document.getElementById('triage-cancel').click();
    const stopping = await kit.until(() => { const now = look(); return now.stopDisabled ? now : ''; }, 'Stop to say it is stopping', 15000);
    gates.get(jobs[1].url)(null);
    const done = await run;
    const after = await kit.until(() => { const now = look(); return now.words === '' ? now : ''; }, 'the idle dialog to come back', 15000);
    // L2a (owner 7 Nov 2026, three statuses): a read that could not be made is listed as "Couldn't read" with its reason, counted apart, and offered again; the others are unchanged.
    const reads = {[jobs[1].url]: {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null, simple: true, why: ''}, [jobs[2].url]: {unreadable: true, why: 'timeout'}};
    const mixed = await runTriage([jobs[1], jobs[2]], async job => reads[job.url]);
    const rows = [...document.querySelectorAll('#triage-results li')].map(li => li.textContent.replace(/\s+/g, ' ').trim());
    const again = (await import('./pages/jobs-triage.js')).readOf(jobs[2].url);
    // Gitar on #3556: the re-offer and the reason were never asserted (the old `read !== null` would pass the line above too): the idle dialog must offer the unreadable job again, and the chip's tooltip is the reason.
    const offered = (await kit.until(() => { const now = look(); return now.words === '' ? now : ''; }, 'the idle dialog after the mixed run', 15000)).footer;
    const reason = document.querySelectorAll('#triage-results li')[1]?.querySelector('[title]')?.title, under = document.querySelectorAll('#triage-results li')[1]?.querySelector('small')?.textContent, calm = document.querySelectorAll('#triage-results li')[0]?.querySelector('small');
    // L2b: once every read is in, the simple forms' questions go to ONE match: the dialog says so, has no Stop (a call cannot be stopped), and the form's line is drawn again with what it lacks.
    const asks = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: null, simple: true, why: '', questions: ['Start date']};
    let answerMatch; const held = new Promise(resolve => { answerMatch = resolve; }), asked = [];
    const matched = runTriage([jobs[0]], async () => asks, async reads => { asked.push(reads); return held; });
    const matching = await kit.until(() => { const now = look(); return now.words === 'Matching your saved answers…' ? now : ''; }, 'the matching words while the match is held', 15000);
    answerMatch({[jobs[0].url]: {missing: [{kind: 'detail', label: 'Notice period'}], unjudged: 0}});
    await matched;
    const split = document.querySelector('#triage-results li [title]')?.title;
    const splitChip = document.querySelector('#triage-results li')?.textContent.replace(/\s+/g, ' ').trim();
    // 13 Dec 2026, seen in the owner's app: without Jobadabra's browser every row ended "Not checked". The press downloads it first, with Cancel, and then goes on by itself; the demo names the state (settings.demoBrowser), the test plays main's events.
    const {showBrowserProgress} = await import('./pages/browser-progress.js');
    document.getElementById('triage-close').click();
    document.getElementById('triage-open').click();
    const reopened = look(), press = () => document.getElementById('triage-start').click(), cancelButton = () => document.getElementById('triage-cancel');
    press();
    const loading = await kit.until(() => { const now = look(); return now.browser ? now : ''; }, 'the download inside the dialog', 15000);
    const mb = 1048576, at = Date.now();
    showBrowserProgress({step: 'download', bytes: 50 * mb, total: 200 * mb, started: at});
    const holding = cancelButton(), half = document.getElementById('triage-browser').innerText;
    showBrowserProgress({step: 'download', bytes: 90 * mb, total: 200 * mb, started: at});
    const sameButton = holding === cancelButton(), label = holding.textContent;
    const cancelOpen = document.getElementById('triage-dialog').open;
    showBrowserProgress({step: 'cancelled'});   // what main answers to the press
    const given = await kit.until(() => { const now = look(); return now.footer.length === 2 && !now.browser ? now : ''; }, 'the idle dialog after Cancel', 15000);
    press();
    await kit.until(() => look().browser, 'the download again', 15000);
    showBrowserProgress({step: 'failed', error: 'The download stopped.'});
    const failed = {footer: look().footer, text: document.getElementById('triage-browser').innerText, running: look().words};
    showBrowserProgress({step: 'ready'});
    const went = await kit.until(() => { const now = look(); return !now.browser && now.results.length ? now : ''; }, 'the check to go on by itself', 15000);
    const inText = document.querySelectorAll('#triage-browser button').length, browser = {inText, cancelOpen, open: document.getElementById('triage-dialog').open, reopened, loading, half, sameButton, label, given, failed, went};
    return {steps, idle, first, ticked, second, stopping, done, after, order: jobs.map(job => job.company), gated: [...gates.keys()].length, mixed, rows, again, offered, reason, under, calm, browser, matching: matching.footer, asked, split, splitChip};
  }});
});

test('the moment a check starts the dialog says which job it is reading, with a bar that is moving', live, () => {
  const {first} = screen.result;
  assert.equal(first.seen, '1 of 3');
  assert.match(first.words, /^Alder Works · Running Engineer 1$/, 'the job\'s title and company, never the company alone');
  assert.equal(first.sliding, true, 'before the first read ends the bar slides, so a running check never looks still');
});

test('while the first read is still held the dialog keeps changing by itself: the seconds count up and the words stay', live, () => {
  const {first, ticked} = screen.result;
  assert.match(first.elapsed, /^Getting started · \d+:\d\d$/);
  assert.notEqual(ticked.elapsed, first.elapsed);
  assert.equal(ticked.words, first.words);
  assert.deepEqual(first.results, [], 'nothing finished yet');
});

test('closing the readiness popup leaves a counted button back to the same running check', live, () => {
  const {startup, queued, resumeLabel, resumed} = screen.result.steps;
  assert.match(startup.elapsed, /^Starting Jobadabra’s browser · 0:0\d$/);
  assert.match(queued.elapsed, /^Waiting for the browser to open this job · 0:0\d$/);
  assert.equal(resumeLabel, 'View check (0/3)');
  assert.equal(resumed, true);
});

test('the read\'s steps change the line at once, each with its own seconds; another job\'s or an unknown step changes nothing', live, () => {
  const {steps} = screen.result;
  assert.equal(steps.opened, true);
  assert.match(steps.opening.elapsed, /^Opening the page · 0:0\d$/);
  assert.deepEqual([steps.foreign, steps.unknown, steps.otherQuery], [false, false, false]);
  assert.match(steps.pressing.elapsed, /^Pressing Apply · 0:0\d$/);
  assert.equal(steps.pressing.seen, '1 of 3');
  assert.match(steps.pressing.words, /^Alder Works · Running Engineer 1$/);
});

test('after one read the bar shows its share and names the next job', live, () => {
  const {second} = screen.result;
  assert.match(second.words, /^Birch Labs · Running Engineer 2$/);
  assert.match(second.elapsed, /^Getting started · 0:0\d$/, 'each job starts at its first step, with its own seconds');
  assert.equal(second.width, '33%');
  assert.equal(second.sliding, false);
  assert.equal(second.results.length, 1, 'the finished job is listed as soon as it lands');
  assert.match(second.results[0], /^Alder Works · Running Engineer 1/);
});

test('while it runs there is one footer: Close and Stop, no stale Check, no inline Cancel, and the count cannot be edited', live, () => {
  const {idle, first, second} = screen.result;
  assert.deepEqual(idle.footer, ['Close', 'Check 3 jobs']);
  for (const state of [first, second]) {
    assert.deepEqual(state.footer, ['Close', 'Stop']);
    assert.equal(state.inline, 0, 'no second Cancel inside the progress');
    assert.equal(state.fieldLocked, true, 'the count is read-only while the check runs');
    assert.deepEqual([state.scope, state.lead, state.choice], ['3 best matches · nothing is filled or sent', false, false], 'one muted line in place of the explanation, the number and the guess');
  }
  assert.equal(idle.fieldLocked, false);
});

test('Stop says it is stopping, reads nothing more, and the idle dialog comes back with Check', live, () => {
  const {stopping, done, after, gated} = screen.result;
  assert.match(stopping.words, /^Stopping/);
  assert.equal(stopping.stopDisabled, true);
  assert.deepEqual(done, {read: 1, failed: 0, gone: 0}, 'only the one finished read counts');
  assert.equal(gated, 2, 'the third job was never read');
  assert.deepEqual(after.footer, ['Close', 'Check 2 jobs'], 'the one job read is no longer offered');
  assert.deepEqual([after.scope, after.results.length], ['Stopped · 1 of 3 checked', 1], 'what it found stays until the dialog closes');
  assert.equal(after.fieldLocked, false);
  assert.equal(after.inline, 0);
});

test('a read that could not be made is listed as Couldn\'t read with its reason, counted apart from the reads, and the one that needs nothing says Can auto-apply', live, () => {
  const {mixed, rows, again} = screen.result;
  assert.deepEqual(mixed, {read: 1, failed: 1, gone: 0});
  assert.equal(rows.length, 2);
  assert.match(rows[0], /Birch Labs.*Can auto-apply/);
  assert.match(rows[1], /Cedar Group.*Couldn't read/);
  assert.equal(again.unreadable, true, 'the unreadable read is kept, so the chip can say why');
});

test('the job that could not be read is offered again by the next Check, and its chip says why in words', live, () => {
  const {offered, reason, under, calm} = screen.result;
  assert.deepEqual(offered, ['Close', 'Check 1 job'], 'only the unreadable job is left to offer (the two reads that worked are not)');
  assert.deepEqual([under, calm], ['took too long', null], 'on a second line, only for the form that was not read');
  assert.equal(reason, 'took too long', 'the reason for a timeout, in words, never the raw id');
});

test('after the reads the dialog matches the questions once, says so, has no Stop, and the form that lacks a detail says which', live, () => {
  const {matching, asked, split, splitChip} = screen.result;
  assert.deepEqual(matching, ['Close'], 'while matching there is no Stop: the call cannot be stopped');
  assert.deepEqual(asked, [[{url: 'https://jobs.triage-running.example/roles/1', questions: ['Start date']}]], 'one match, for the simple form\'s questions');
  assert.equal(split, 'needs your details: Notice period');
  assert.match(splitChip, /Alder Works.*Simple form/);
});

test('without Jobadabra\'s browser the press downloads it in the dialog first, Cancel gives the dialog back, and the check goes on by itself after it', live, () => {
  const {inText, cancelOpen, open, reopened, loading, half, sameButton, label, given, failed, went} = screen.result.browser;
  assert.deepEqual([reopened.lead, reopened.choice, /^\d+ jobs?/.test(reopened.scope)], [true, true, true], 'a closed dialog opens on the choice again');
  assert.deepEqual([loading.footer, loading.words, loading.lead, loading.choice], [['Cancel'], '', false, false], 'one button, in the footer; nothing is checked yet');
  assert.match(half, /Getting Jobadabra's browser[\s\S]*25% · 50 of 200 MB[\s\S]*The check then starts by itself/);
  assert.deepEqual([sameButton, label], [true, 'Cancel'], 'a press on Cancel lands while the share moves');
  assert.deepEqual([given.lead, given.footer[0]], [true, 'Close']);
  assert.deepEqual([inText, cancelOpen, open], [0, true, true], 'Cancel stops the download only: the dialog stays');
  assert.deepEqual(failed.footer, ['Close', 'Try again']);
  assert.match(failed.text, /The download stopped\./);
  assert.equal(failed.running, '');
  assert.ok(went.results.length >= 1);
});
