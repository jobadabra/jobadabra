// One-job Apply drives the real Jobs renderer: hidden-browser replies show Sessions or the refusal, never Chrome's Opened state.
// Cheapest-layer coverage: apply-one-follows-mode.test.js pins saved mode → queued reply with visible launchers forbidden; this file pins that reply → row and Sessions toast.
// No existing journey expectation changed: the Standard-mode journeys keep their meaning; no new browser journey is needed to exercise this renderer branch.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
// The imported pages own background clocks; let them run without keeping this renderer test process open.
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const doc = globalThis.document, found = doc.getElementById.bind(doc);
doc.getElementById = id => {
  let node = found(id);
  if (!node) {
    node = doc.createElement('div'); node.id = id; doc.body.append(node);
    if (id.startsWith('nav-')) { const dot = doc.createElement('span'); dot.className = 'nav-dot'; node.append(dot); }
  }
  return node;
};
let reply, reads = 0, held = Promise.resolve();   // held: a readiness answer the test releases
const calls = [], views = [];
globalThis.window.pilot = new Proxy({
  applyReadiness: async (job, options) => { calls.push(['applyReadiness', job.url, options]); await held; return {kit: {ok: true}, check: null}; },   // R2 (8 Nov 2026): every row Apply gets the job ready first
  applyOne: async (...args) => { calls.push(args); return reply; },
  jobs: async () => { reads++; return null; },
  pageView: async view => { views.push(view); },
  unapplyJob: async url => { calls.push(['unapplyJob', url]); return {ok: true}; },
}, {get: (all, key) => all[key] || (async () => null)});
const {shared} = await import('../../../renderer/pages/shared.js');
const {jobsState} = await import('../../../renderer/pages/jobs-state.js');
const {renderJobs, applySaved} = await import('../../../renderer/pages/jobs-render.js');
// The Jobs page's start-up hands the rows its functions (pages/jobs-apply.js wireApplyDialog); this test draws rows without that start-up, so it hands the same ones in.
const {wireRowApply} = await import('../../../renderer/pages/jobs-apply-row.js');
const {startedApplying} = await import('../../../renderer/pages/jobs.js');
const {askFullAutomation} = await import('../../../renderer/pages/apply-settings.js');
const {sayRefused, toastMessage} = await import('../../../renderer/pages/startup.js');
wireRowApply({startedApplying, confirm: askFullAutomation, toastMessage, sayRefused});
const $ = id => doc.getElementById(id);

function draw(result) {
  reply = result; calls.length = 0; reads = 0;
  const job = {url: 'https://jobs.example.test/one', title: 'Engineer', company: 'Acme', location: 'Berlin', work_mode: 'remote', stage: 'Kit ready', status: 'saved', kit: true, skills: []};
  shared.allJobs = [job]; shared.openedInChrome.clear();
  jobsState.filters = ['saved']; jobsState.statFilter = null;
  $('sort-by').value = 'best'; $('filter-text').value = '';
  $('toasts').replaceChildren();
  renderJobs();
  const button = $('jobs-body').querySelector('button.row-main');
  return {job, button};
}

test('pressing Apply on a row queued in Background mode marks Applying, rereads jobs and links its success toast to Sessions without marking Chrome opened', async () => {
  const {job, button} = draw({background: true, ok: true, message: '1 application queued in the background.'});
  await button.listeners.click[0]({});
  assert.deepEqual(calls, [['applyReadiness', job.url, {say: true}], [job.url, {title: job.title, company: job.company, location: job.location, workMode: job.work_mode}, null]], 'Apply readiness first, then the start in the saved mode (no pick)');
  assert.equal(job.stage, 'Applying', 'startedApplying patches the real row');
  assert.equal(reads, 1, 'and rereads the stored jobs');
  assert.equal(shared.openedInChrome.size, 0, 'hidden-browser success never marks a visible tab opened');
  const toast = $('toasts').querySelector('.toast');
  assert.match(toast.textContent, /Applying started1 application queued in the background/);
  assert.equal(toast.classList.contains('tone-good'), true);
  assert.equal(toast.classList.contains('toast-link'), true);
  toast.querySelector('.toast-next').click();
  assert.equal(views.at(-1), 'sessions', 'the outcome target opens Sessions');
});

test('a hidden-browser refusal says why without changing the job or relabelling Apply as No link', async () => {
  const {job, button} = draw({background: true, ok: false, error: 'Confirm Full automation in Settings first.'});
  await button.listeners.click[0]({});
  assert.equal(job.stage, 'Kit ready');
  assert.equal(reads, 0);
  assert.equal(shared.openedInChrome.size, 0);
  assert.equal(button.textContent, 'Apply in Chrome');
  const toast = $('toasts').querySelector('.toast');
  assert.match(toast.textContent, /Apply did not startConfirm Full automation in Settings first\./);
  assert.equal(toast.classList.contains('tone-warn'), true);
  assert.doesNotMatch($('toasts').textContent, /No link|Could not open the job/);
});

test('a refusal that comes with the job\'s own row says its reason, never "undefined"', async () => {
  const {button} = draw({background: true, ok: false, error: 'Already open.', outcomes: [{url: 'https://jobs.example.test/one', status: 'not-started', reason: 'Already open.'}]});
  await button.listeners.click[0]({});
  assert.match($('toasts').querySelector('.toast').textContent, /Apply did not startAlready open\./);
});

// Owner, 7 Nov 2026 ("Change the label (Recommended)"): the row's Apply button says where the application runs, from the saved mode.
test('the row\'s Apply button says the saved mode: in Chrome, in background, automatically', () => {
  const was = shared.state;
  try {
    for (const [mode, label] of [['check', 'Apply in Chrome'], ['fill', 'Apply in background'], ['auto', 'Apply automatically']]) {
      shared.state = {settings: {apply: {mode, chosenAt: '2026-11-07T00:00:00Z', ...(mode === 'auto' ? {autoConfirmedAt: '2026-11-07T00:00:00Z'} : {})}}};
      assert.equal(draw({ok: true}).button.textContent, label, mode);
    }
    shared.state = {settings: {}};
    assert.equal(draw({ok: true}).button.textContent, 'Apply in Chrome', 'nothing saved reads as Standard automation');
  } finally { shared.state = was; }
});

// Gitar review on #3437: saving the mode in Settings → Apply must redraw the rows, not only remember it. Plays the save: the
// rows are drawn in Standard, Settings saves Background, and the same list now says "Apply in background" without another action.
test('saving a new Apply mode in Settings redraws the rows with its label', () => {
  const was = shared.state;
  try {
    shared.state = {settings: {apply: {mode: 'check', chosenAt: '2026-11-07T00:00:00Z'}}};
    assert.equal(draw({ok: true}).button.textContent, 'Apply in Chrome');
    applySaved({apply: {mode: 'fill', chosenAt: '2026-11-07T00:00:00Z'}});
    assert.equal($('jobs-body').querySelector('button.row-main').textContent, 'Apply in background');
  } finally { shared.state = was; }
});

// Code review of R2 (8 Nov 2026): a ⋯ menu pick closed the menu and said nothing for the 20-40 s of Apply readiness, and a second pick drafted and queued the same job twice.
test("a ⋯ menu pick says the check runs, and a second pick on the same job while it runs starts nothing", async () => {
  const {createRowApply} = await import('../../../renderer/pages/jobs-apply-row.js');
  const {job} = draw({background: true, ok: true, message: '1 application queued in the background.'});
  let release;
  held = new Promise(done => { release = done; });
  const pick = createRowApply(job, {rerender: () => {}}).modeItems().find(item => item.label === 'Background automation');
  const first = pick.run(), second = pick.run();
  await second;
  assert.match($('toasts').textContent, /Checking apply readiness/, 'the pick says the check runs');
  release();
  await first;
  held = Promise.resolve();
  assert.deepEqual(calls.map(call => call[0]), ['applyReadiness', job.url], 'one readiness, one start');
  assert.deepEqual(calls[1][2], {mode: 'fill', autoConfirmedAt: '', linkedinConfirmedAt: ''}, 'the pick goes with the start');
});

// Gitar on #3630 (8 Nov 2026): only the menu pick took the job's lock, so the row's Apply pressed while a pick was getting ready started the same job a second time.
test("the row's Apply pressed while a ⋯ menu pick on the same job gets ready starts nothing more", async () => {
  const {createRowApply} = await import('../../../renderer/pages/jobs-apply-row.js');
  const {job} = draw({background: true, ok: true, message: '1 application queued in the background.'});
  let release;
  held = new Promise(done => { release = done; });
  const applier = createRowApply(job, {rerender: () => {}});
  const pick = applier.modeItems().find(item => item.label === 'Background automation').run();
  for (let turn = 0; turn < 50 && !calls.length; turn++) await Promise.resolve();   // the pick's readiness check is out (held): the press comes while it gets ready
  assert.deepEqual(calls.map(call => call[0]), ['applyReadiness'], 'the pick is getting ready before the press');
  const press = applier.start(null);
  release();
  await Promise.all([pick, press]);
  held = Promise.resolve();
  assert.deepEqual(calls.map(call => call[0]), ['applyReadiness', job.url], 'one readiness, one start');
  assert.deepEqual(calls[1][2], {mode: 'fill', autoConfirmedAt: '', linkedinConfirmedAt: ''}, 'the start is the pick\'s, in the picked mode (Gitar on #3630)');
});

// #3638 (12 Nov 2026): the kitless row's Apply took no lock, so pressing it while a ⋯ menu pick's readiness (which drafts the kit) ran drafted the kit twice (AI credit twice).
test("a kitless row's Apply pressed while a ⋯ menu pick on the same job gets ready asks readiness once", async () => {
  const {createRowApply} = await import('../../../renderer/pages/jobs-apply-row.js');
  const {job} = draw({background: true, ok: true, message: '1 application queued in the background.'});
  job.kit = false; job.code = 'JOB-3638'; job.status = 'saved'; job.stage = 'Saved';
  renderJobs();
  const button = $('jobs-body').querySelector('button.row-main');
  assert.match(button.className, /state-apply/, 'a kitless row offers Apply');
  let release;
  held = new Promise(done => { release = done; });
  const pick = createRowApply(job, {rerender: () => {}}).modeItems().find(item => item.label === 'Background automation').run();
  for (let turn = 0; turn < 50 && !calls.length; turn++) await Promise.resolve();
  assert.deepEqual(calls.map(call => call[0]), ['applyReadiness'], 'the pick is drafting the kit');
  const press = button.listeners.click[0]({});
  release();
  await Promise.all([pick, press]);
  held = Promise.resolve();
  assert.deepEqual(calls.map(call => call[0]), ['applyReadiness', job.url], 'one readiness (one draft), one start');
});

// The row's own press still shows Preparing while it drafts (the row redraws from the shared tracker).
test("a kitless row's Apply shows Preparing while it drafts, then starts", async () => {
  const {job} = draw({ok: true});
  job.kit = false; job.code = 'JOB-3638b'; job.url = 'https://jobs.example.test/kitless-b'; job.stage = 'Saved';
  renderJobs();
  const button = $('jobs-body').querySelector('button.row-main');
  let release;
  held = new Promise(done => { release = done; });
  const press = button.listeners.click[0]({});
  for (let turn = 0; turn < 50 && !calls.length; turn++) await Promise.resolve();
  assert.match($('jobs-body').querySelector('button.row-main').className, /state-prepare/, 'the row reads Preparing while the draft runs');
  release();
  await press;
  held = Promise.resolve();
  assert.deepEqual(calls.map(call => call[0]), ['applyReadiness', job.url], 'then it starts');
  assert.equal(job.kit, true);
});

// Owner's screenshot, 18 Dec 2026: right after a ⋯ Full automation pick the row still read "Saved" with "Apply automatically" while the queue was made (no session yet: the
// store's writes first, ~30 s in the log). From the start on, the row reads the pipeline's Filling and its one button is Open, busy; once the session is in the list, Open opens it.
test('while a start is being queued the row reads Filling with a busy Open, never Apply; then Open opens the session', async () => {
  let answer;
  const queued = new Promise(done => { answer = done; });
  const was = shared.state;
  shared.state = {settings: {apply: {mode: 'auto', chosenAt: '2026-12-18T08:00:00Z', autoConfirmedAt: '2026-12-18T08:00:00Z'}}};   // a hidden-browser mode, already chosen
  const {job, button} = draw(queued);
  const press = button.listeners.click[0]({});
  for (let turn = 0; turn < 50 && calls.length < 2; turn++) await Promise.resolve();
  const row = () => $('jobs-body').querySelector('article.job-row'), main = () => row().querySelector('button.row-main');
  assert.equal(main().textContent, 'Open');
  assert.equal(main().disabled, true);
  assert.equal(main().getAttribute('aria-busy'), 'true', 'the shared spinner');
  assert.match(row().querySelector('.status-cell').textContent, /Filling/);
  assert.doesNotMatch(row().textContent, /Saved|Apply automatically|Apply in the background|Apply in Chrome/);
  const {sessionList} = await import('../../../renderer/pages/sessions.js');
  sessionList.push({id: 'fc5ce03b', kind: 'form', url: job.url, status: 'done', background: {state: 'queued', mode: 'auto'}});
  answer({background: true, ok: true, message: '1 application queued in the background.'});
  await press;
  assert.equal(main().textContent, 'Open');
  assert.equal(main().disabled, false, 'the session is in the list: Open opens it');
  assert.match(row().querySelector('.status-cell').textContent, /Filling/);
  sessionList.length = 0;
  shared.state = was;
});

test('one hidden application is visible during readiness and dispatch, then its pending card goes away', async t => {
  const old = shared.state;
  let ready, dispatched;
  shared.state = {settings: {apply: {mode: 'fill', chosenAt: '2026-12-18T08:00:00Z'}}};
  held = new Promise(done => { ready = done; });
  const {job, button} = draw(new Promise(done => { dispatched = done; }));
  t.after(() => { ready(); dispatched({background: true, ok: false}); held = Promise.resolve(); shared.state = old; });
  const press = button.listeners.click[0]({});
  for (let turn = 0; turn < 50 && !calls.length; turn++) await Promise.resolve();
  assert.equal(shared.applyStarts.get(job.url)?.phase, 'readiness');
  assert.equal(shared.applyStarts.get(job.url)?.company, 'Acme');
  ready();
  for (let turn = 0; turn < 50 && calls.length < 2; turn++) await Promise.resolve();
  assert.equal(shared.applyStarts.get(job.url)?.phase, 'queue');
  dispatched({background: true, ok: false, error: 'Fictional refusal'});
  await press;
  assert.equal(shared.applyStarts.has(job.url), false);
});

// #4855 review: with no mode chosen yet the first-Apply question opens before anything is queued, and Chrome's mode may offer the extension: the row is not marked Filling then.
test('a start that does not go straight to the hidden browser is not marked Filling', async () => {
  const {queuesNow} = await import('../../../renderer/pages/jobs-apply-row.js');
  const chosen = mode => ({apply: {mode, chosenAt: '2026-12-18T08:00:00Z'}});
  assert.equal(queuesNow(null, {}), false, 'no mode chosen: the first-Apply question comes first');
  assert.equal(queuesNow(null, chosen('check')), false, 'Chrome: the extension may be offered first');
  assert.equal(queuesNow(null, chosen('fill')), true);
  assert.equal(queuesNow({mode: 'auto'}, {}), true, 'a ⋯ pick carries its mode');
});

// Owner's screenshot, 18 Dec 2026: a "Not eligible" job with Full automation saved showed the yellow "Apply automatically", which fills and never sends such a job.
// Its row says "Apply in background" and its press starts that mode (owner: "Apply in the background (Recommended)").
test('a not-eligible job under Full automation offers Apply in background and starts in that mode', async () => {
  const was = shared.state;
  shared.state = {settings: {apply: {mode: 'auto', chosenAt: '2026-12-18T08:00:00Z', autoConfirmedAt: '2026-12-18T08:00:00Z'}}};
  const {job} = draw({background: true, ok: true, message: '1 application queued in the background.'});
  job.ineligible = 'Needs a work permit for Switzerland';
  renderJobs();
  const button = $('jobs-body').querySelector('button.row-main');
  assert.equal(button.textContent, 'Apply in background');
  await button.listeners.click[0]({});
  assert.deepEqual(calls.at(-1)[2], {mode: 'fill'}, 'started as Background, never Full automation');
  shared.state = was;
});

// Owner, 18 Dec 2026: "8 jobs stuck in Applying" had no button; "Ask 'Was it sent?' (Recommended)". The row asks, and Not submitted puts the job back (unapplyJob).
test('a job still Applying with no session asks "Was it sent?"; Not submitted puts it back to Kit ready', async () => {
  const {job} = draw({ok: true});
  Object.assign(job, {stage: 'Applying', status: 'applied'});
  jobsState.filters = ['all'];
  renderJobs();
  const button = $('jobs-body').querySelector('button.row-main');
  assert.equal(button?.textContent, 'Was it sent?');
  const pressed = button.listeners.click[0]({});
  for (let turn = 0; turn < 50 && !doc.querySelector('.own-popup button, dialog button'); turn++) await Promise.resolve();
  const notSent = [...doc.querySelectorAll('button')].find(node => node.textContent === 'Not submitted');
  assert.ok(notSent, 'the question offers Not submitted');
  notSent.listeners.click[0]({});
  await pressed;
  for (let turn = 0; turn < 50 && job.stage === 'Applying'; turn++) await Promise.resolve();
  assert.deepEqual(calls.at(-1), ['unapplyJob', job.url], 'the store is asked to put it back');
  assert.equal(job.stage, 'Kit ready');
  assert.equal(job.status, 'saved');
});

test('an unconfirmed send opens its existing session for verification and cannot be reset or marked from the Jobs menu', async () => {
  const {job} = draw({ok: true});
  Object.assign(job, {stage: 'Applying', status: 'applied'});
  jobsState.filters = ['all'];
  const {sessionList} = await import('../../../renderer/pages/sessions.js');
  const {closeMenu} = await import('../../../renderer/components.js');
  const attempt = {id: 'unknown-receipt', kind: 'form', url: job.url, background: {state: 'needs_user_handoff', reason: 'submission_outcome_unknown', attempt: 'reserved-1'}};
  sessionList.push(attempt);
  try {
    renderJobs();
    const row = $('jobs-body').querySelector('article.job-row');
    assert.equal(row.querySelector('button.row-main').textContent, 'Check submission');
    row.querySelector('.ui-more').click();
    assert.doesNotMatch(doc.querySelector('.ui-menu').textContent, /I submitted|Not submitted|Mark applied|Dismiss|Apply to this job/i);
    const {renderBoard, wireBoardSession, moveJob} = await import('../../../renderer/pages/jobs-board.js');
    const opened = [];
    wireBoardSession(id => opened.push(id));
    renderBoard([job]);
    const card = $('jobs-board').querySelector('.board-card');
    assert.equal(card.draggable, false, 'dragging cannot bypass verification');
    const verify = card.querySelector('button');
    assert.equal(verify.textContent, 'Check submission');
    verify.click();
    await moveJob(job, 'Applied');
    assert.deepEqual(opened, [attempt.id, attempt.id], 'both verification and a stale stage move open the held session');
    assert.deepEqual(calls, []);
  } finally {
    closeMenu();
    sessionList.length = 0;
  }
});

// Code review of R2 (8 Nov 2026): a form filled on the server opens its hand-off (Review and submit); the ⋯ menu's per-job modes would start it afresh and skip those answers.
test("a job filled on the server offers no per-job Apply modes; a job with a kit does", async () => {
  const menuOf = more => {
    const row = $('jobs-body').querySelector('article.job-row');
    const button = [...row.querySelectorAll('button')].find(item => item.getAttribute('aria-label') === more);
    button.listeners.click[0]({stopPropagation() {}, preventDefault() {}});
    return [...doc.querySelectorAll('.ui-menu-heading')].map(item => item.textContent);
  };
  const {job} = draw({ok: true});
  const more = [...$('jobs-body').querySelectorAll('button')].map(item => item.getAttribute('aria-label')).find(Boolean);
  assert.deepEqual(menuOf(more), ['Apply to this job with'], `the ⋯ menu (${more}) of a job with a kit offers the modes`);
  job.ready = true;
  (await import('../../../renderer/components.js')).closeMenu();
  renderJobs();
  assert.deepEqual(menuOf(more), [], 'a server-filled job offers none');
});

// A312 (seen live in 0.9.110, via coordinator 27): while a row said "Sending it to the server", its Apply stayed active; a press was refused or took the job away from the server.
// While a job is on its way to our servers, the row's main button is the busy one a job with a session not ready yet shows: disabled, with the spinner.
test('A312: while a job is sent to our servers its row offers no Apply, the same busy button a starting session shows', () => {
  const job = {url: 'https://jobs.example.test/server', title: 'Engineer', company: 'Acme', location: 'Berlin', stage: 'Kit ready', status: 'saved', kit: true, skills: []};
  shared.allJobs = [job]; shared.openedInChrome.clear();
  jobsState.filters = ['saved']; jobsState.statFilter = null;
  jobsState.toServer.add(job.url);
  try {
    renderJobs();
    const button = $('jobs-body').querySelector('button.row-main');
    assert.deepEqual([button.disabled, button.getAttribute('aria-busy')], [true, 'true'], 'no press while the server takes it');
    assert.equal(button.listeners?.click, undefined, 'and nothing would run if it were pressed');
  } finally { jobsState.toServer.delete(job.url); }
  renderJobs();
  assert.equal($('jobs-body').querySelector('button.row-main').disabled, false, 'Apply comes back once the server answered');
});
