// Jobs' "Apply to jobs" dialog (owner, 28 Oct 2026 rework of #2317): it applies to jobs. The same three cards as Settings → Apply, only a built mode
// can be picked (the others say Coming soon), a pick is that batch's mode only and never writes Settings (owner, 7 Nov 2026, #3363), and the button says "Apply to N jobs".
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import {applyButtonLabel, applyDialogOutcome, applyDialogPick, applyDialogStart, confirmBeforeStart, createApplyStartGate, openingMode, rememberPick} from '../../../renderer/apply-dialog-model.js';
import {MODES, batchConfirmation, batchOf, modeBuilt, modeRunner} from '../../../renderer/apply-settings-model.js';
import {registerApplyHandlers} from '../../../lib/apply-handlers.js';
import {guard} from '../../../lib/apply-choice-gate.js';

const desktop = path.resolve(import.meta.dirname, '../../..');
const read = file => readScreenSource(path.join(desktop, file), 'utf8');

function register(mode, {chosen = true, queue = false} = {}) {
  const handles = new Map(), starts = [], saves = [], queued = [];
  let settings = {apply: {mode, chosenAt: chosen ? '2026-10-27T00:00:00.000Z' : ''}};
  const storage = {settings: () => settings, saveSettings: patch => { saves.push(patch); }};
  const ipcMain = {handle: guard((name, handler) => handles.set(name, handler), () => storage)};
  registerApplyHandlers({DEMO: false, extensionGate: () => null, allowanceBlock: async () => null, needsNotion: () => null,
    claudeConsent: async () => true, ipcMain, log: () => {}, here: desktop, storage, toWindow: () => {}, track: () => {}, shell: {},
    prepareKitFor: async () => ({}), startClaude: async () => ({ok: true}), getRecipeReporter: () => null, cloud: {}, clock: () => Date.parse('2026-12-21T10:00:00Z'),
    background: {canQueue: () => ({ok: true}), enqueue: async (...args) => { queued.push(args); return {ok: true}; }},   // Jobadabra's browser is there (without it: browser-first.test.js)
    applyRunner: {start: async (_storage, options, _open, _list, _launch, _next, _prepare, _report, hooks) => {
      starts.push(options);
      return queue ? hooks.enqueue([{url: 'https://jobs.example.test/queue'}], options.applyMode, {allowIneligible: true}) : {ok: true};
    }}});
  return {handles, starts, saves, queued, setSettings: value => { settings = value; }};
}

test('the primary button applies to jobs: "Apply to N jobs" from the count, never a settings action', () => {
  assert.equal(applyButtonLabel('3'), 'Apply to 3 jobs');
  assert.equal(applyButtonLabel(1), 'Apply to 1 job');
  assert.equal(applyButtonLabel('10'), 'Apply to 10 jobs');
  for (const bad of ['', '0', '11', '1.5', 'x']) assert.equal(applyButtonLabel(bad), 'Apply to jobs', bad);
  const page = read('renderer/pages/jobs-apply.js');
  assert.match(page, /applyButtonLabel\(/);
  assert.doesNotMatch(page + read('renderer/apply-dialog-model.js'), /Confirm Apply mode|Unavailable|for review'|saved to Settings/);
});

test('an unbuilt mode cannot be picked in the dialog: nothing is asked or written', async () => {
  let asked = 0;
  const confirm = async () => { asked++; return true; };
  for (const mode of MODES.filter(item => !modeBuilt(item.id)).map(item => item.id)) assert.equal((await applyDialogPick({mode, settings: {}, confirm})).ok, false, mode);
  assert.equal((await applyDialogPick({mode: 'other', settings: {}, confirm})).ok, false);
  assert.equal(asked, 0);
});

// Owner, 7 Nov 2026, #3363: "We don't want to change the settings from the Apply to jobs. We should let the user explicitly go and change that in the settings."
// The old rule (28 Oct 2026: a card pick is saved through Settings → Apply's writer) is replaced for this dialog only; this test asserts the opposite of the one it replaces.
test('a pick in the dialog is that batch\'s mode only: Start carries it, Settings is never written', async () => {
  const registered = register('fill');
  const pick = await applyDialogPick({mode: 'check', settings: {apply: {mode: 'fill'}}, confirm: async () => assert.fail('Standard automation asks nothing')});
  assert.deepEqual(pick, {ok: true, mode: 'check', autoConfirmedAt: '', linkedinConfirmedAt: ''});
  assert.equal((await applyDialogStart({count: '2', pick: pick.mode, autoConfirmedAt: pick.autoConfirmedAt, start: args => registered.handles.get('apply')({}, args)})).ok, true);
  assert.deepEqual(registered.starts, [{n: 2, mode: 'chrome', applyMode: 'check', checkFirst: true, pick: 'check'}], 'the batch ran in the pick, not in Settings\' Background mode');
  assert.deepEqual(registered.saves, [], 'nothing was written to Settings');
  const next = await applyDialogStart({count: '1', start: args => registered.handles.get('apply')({}, args)});   // the next dialog: no click, no pick
  assert.equal(next.ok, true);
  assert.deepEqual(registered.starts[1], {n: 1, mode: 'background', applyMode: 'fill', checkFirst: true}, 'with no pick the batch follows Settings, which never changed');
  const page = read('renderer/pages/jobs-apply.js');
  assert.doesNotMatch(page, /saveSettings\(|save as saveApplySettings/, 'the dialog has no writer of settings.apply');
  assert.match(page, /picked = openingMode\(\); confirmedAt = '';/, 'every open starts on the last batch\'s pick, with no confirmation of its own');
});

// Owner, 7 Nov 2026: "we can choose a different apply mode every time, for every new batch": Fill, then Full automation, then Fill again, each in its own mode, each Full automation asked in its own call.
test('Full automation is confirmed in the call that picks it: asked again for every batch, declined means no pick, Settings\' own confirmed Full automation is not asked again', async () => {
  const settings = {apply: {mode: 'fill'}}, asks = [], now = () => new Date('2026-11-07T10:00:00.000Z');
  const answer = yes => async () => { asks.push(yes); return yes; };
  assert.deepEqual(await applyDialogPick({mode: 'auto', settings, confirm: answer(true), now}), {ok: true, mode: 'auto', autoConfirmedAt: '2026-11-07T10:00:00.000Z', linkedinConfirmedAt: ''});
  assert.deepEqual(await applyDialogPick({mode: 'fill', settings, confirm: answer(true), now}), {ok: true, mode: 'fill', autoConfirmedAt: '', linkedinConfirmedAt: ''}, 'Background automation carries no confirmation');
  assert.equal((await applyDialogPick({mode: 'auto', settings, confirm: answer(true), now})).ok, true);
  assert.deepEqual(asks, [true, true], 'the second Full automation batch asked again, nothing was inherited from the first');
  assert.equal((await applyDialogPick({mode: 'auto', settings, confirm: answer(false), now})).ok, false, 'declined: the pick stays where it was');
  const confirmedInSettings = {apply: {mode: 'auto', autoConfirmedAt: '2026-11-01T08:00:00.000Z'}};
  assert.deepEqual(await applyDialogPick({mode: 'auto', settings: confirmedInSettings, confirm: async () => assert.fail('Settings\' own confirmation stands'), now}), {ok: true, mode: 'auto', autoConfirmedAt: '', linkedinConfirmedAt: ''});
});

test('the confirmation a batch runs under is the one in its own call (recent) or Settings\' own, never another batch\'s', () => {
  const now = Date.parse('2026-11-07T10:00:00.000Z'), fill = {apply: {mode: 'fill', autoConfirmedAt: '2026-10-01T00:00:00.000Z'}};
  assert.equal(batchConfirmation('2026-11-07T09:59:00.000Z', fill, now), '2026-11-07T09:59:00.000Z', 'a stamp from this call');
  assert.equal(batchConfirmation('2026-11-07T08:00:00.000Z', fill, now), '', 'a stamp two hours old is not this call\'s');
  assert.equal(batchConfirmation('2026-11-07T09:45:00.000Z', fill, now), '', 'a dialog left open past ten minutes asks again');
  assert.equal(batchConfirmation('2026-11-07T10:30:00.000Z', fill, now), '', 'a stamp from the future is no confirmation');
  assert.equal(batchConfirmation('', fill, now), '', 'Settings on Background automation holds no Full automation confirmation');
  assert.equal(batchConfirmation('nonsense', {apply: {mode: 'auto', autoConfirmedAt: '2026-11-01T08:00:00.000Z'}}, now), '2026-11-01T08:00:00.000Z', 'Settings\' own confirmed Full automation');
});

// Why (14 Nov 2026, owner, plan 4b-1, asked via AskUserQuestion: "In the Full auto confirm (Recommended)"): LinkedIn sends only after its own yes, asked in the Full automation confirmation.
test('with Easy Apply on, Full automation\'s confirmation shows the LinkedIn line and its yes is the "LinkedIn may send" stamp; a confirmed Full automation without it asks again', async () => {
  const at = '2026-11-14T10:00:00.000Z', now = () => new Date(at), on = {linkedinJobs: {on: true}, easyApply: {on: true}}, asked = [];
  const confirm = async options => { asked.push(options); return true; };
  assert.deepEqual(await applyDialogPick({mode: 'auto', settings: {...on, apply: {mode: 'fill'}}, confirm, now}), {ok: true, mode: 'auto', autoConfirmedAt: at, linkedinConfirmedAt: at});
  const confirmedBefore = {...on, apply: {mode: 'auto', autoConfirmedAt: '2026-11-01T08:00:00.000Z'}};
  assert.equal((await applyDialogPick({mode: 'auto', settings: confirmedBefore, confirm, now})).linkedinConfirmedAt, at, 'Easy Apply turned on after Full automation was confirmed: asked again');
  const both = {...on, apply: {mode: 'auto', autoConfirmedAt: '2026-11-01T08:00:00.000Z', linkedinConfirmedAt: '2026-11-01T08:00:00.000Z'}};
  assert.deepEqual(await applyDialogPick({mode: 'auto', settings: both, confirm: async () => assert.fail('both yeses stand'), now}), {ok: true, mode: 'auto', autoConfirmedAt: '', linkedinConfirmedAt: ''});
  assert.equal((await applyDialogPick({mode: 'auto', settings: {linkedinJobs: {on: true}, easyApply: {on: false}, apply: {mode: 'fill'}}, confirm, now})).linkedinConfirmedAt, '', 'Easy Apply off: no LinkedIn yes');
  assert.deepEqual(asked, [{linkedin: true}, {linkedin: true}, {linkedin: false}], 'the line shown is the yes stamped');

  const clock = Date.parse(at), fresh = '2026-11-14T09:59:00.000Z';
  assert.deepEqual(batchOf('auto', {autoConfirmedAt: fresh, linkedinConfirmedAt: fresh}, {apply: {mode: 'fill'}}, clock), {autoConfirmedAt: fresh, linkedinConfirmedAt: fresh}, 'this call\'s yeses');
  assert.deepEqual(batchOf('auto', {}, both, clock), {autoConfirmedAt: '2026-11-01T08:00:00.000Z', linkedinConfirmedAt: '2026-11-01T08:00:00.000Z'}, 'Settings\' own yeses');
  assert.deepEqual(batchOf('auto', {}, confirmedBefore, clock), {autoConfirmedAt: '2026-11-01T08:00:00.000Z', linkedinConfirmedAt: ''}, 'no LinkedIn yes anywhere: LinkedIn jobs wait for the person');
  assert.deepEqual(batchOf('fill', {autoConfirmedAt: fresh, linkedinConfirmedAt: fresh}, both, clock), {autoConfirmedAt: '', linkedinConfirmedAt: ''}, 'only Full automation carries a yes');
});

test('a mode is built exactly when it names its batch runner; Standard\'s is the visible Chrome batch, Background\'s the hidden browser', () => {
  assert.deepEqual(Object.fromEntries(MODES.map(mode => [mode.id, modeRunner(mode.id)])), {check: 'chrome', fill: 'background', auto: 'background'});
  for (const mode of MODES) assert.equal(modeBuilt(mode.id), !!modeRunner(mode.id), mode.id);
  const handlers = read('lib/apply-handlers.js');
  assert.match(handlers, /applyMode = fromSettings \? picked \|\| applyOf\(settings\)\.mode/, 'main reads the dialog\'s pick, else the saved (built) mode');
  assert.match(handlers, /background\.enqueue\(jobs, which, batch, eligibility, \{signal: hooks\.signal\}\)/, 'the queue also receives the batch cancellation signal');
  assert.match(handlers, /fromSettings \? modeRunner\(applyMode\)/, 'main starts the runner that mode names');
});

test('the handler forwards the batch mode, confirmations, captured eligibility and cancellation signal to the queue', async () => {
  const registered = register('fill', {queue: true});
  const stamp = '2026-12-21T09:59:00.000Z';
  const result = await registered.handles.get('apply')({}, {n: 1, mode: 'settings', pick: 'auto', autoConfirmedAt: stamp, linkedinConfirmedAt: stamp, checkFirst: false});
  assert.equal(result.ok, true);
  assert.equal(registered.queued.length, 1);
  const [jobs, mode, batch, eligibility, options] = registered.queued[0];
  assert.deepEqual(jobs, [{url: 'https://jobs.example.test/queue'}]);
  assert.equal(mode, 'auto');
  assert.deepEqual(batch, {autoConfirmedAt: stamp, linkedinConfirmedAt: stamp, chosenAt: '2026-12-21T10:00:00.000Z'});
  assert.deepEqual(eligibility, {allowIneligible: true});
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(options.signal.aborted, false);
  assert.deepEqual(registered.saves, [], 'a batch pick never writes Settings');
});

// Why (8 Nov 2026, owner: "bad UI" on the three full-width Inspect buttons): the job's title is the link that opens the Jobs drawer, as in the Jobs list; no button per row.
test('batch outcome inspection is the title link and the Jobs page drawer callback', () => {
  const page = read('renderer/pages/jobs-apply.js');
  assert.match(read('renderer/pages/apply-result.js'), /el\('a', 'apply-outcome-title', row\.title\)/);
  assert.doesNotMatch(page + read('renderer/pages/apply-result.js'), /Inspect job/);
  assert.match(page, /openJob\(job, 'application'\)/);
  assert.doesNotMatch(page, /from '\.\/job-panel\.js'/, 'Jobs injects the drawer opener to avoid a page dependency cycle');
  assert.match(read('renderer/pages/jobs.js'), /wireApplyDialog\(\{startedApplying, openJob: openJobPanel\}\)/);
});

test('fully refused batches keep the error tone when they also have per-job outcomes', () => {
  assert.match(read('renderer/pages/jobs-apply.js'), /view\.note\?\.tone === 'error' \? 'error' : undefined/);
  assert.match(read('renderer/apply-result-model.js'), /'not-started': \['notStarted', 'warn', 'clock', 'notStarted'\]/, 'a verdict about the job is a warning with an icon; only a failure is red; never started is its own count (QA 18 Dec 2026, finding 07)');
  assert.match(read('renderer/pages/jobs-apply.js'), /classList\.toggle\('apply-result'/, 'one state at a time: results hide the form');
  assert.match(read('renderer/pages/jobs-apply.js'), /batchFinished = !!result\.ok;[^\n]*\n\s*showOutcomes\(result/, 'batchFinished is set before showOutcomes: no "Change and try again" over a batch that started jobs');
});

test('Start sends the validated count; the main process runs the saved mode\'s own runner', async () => {
  const registered = register('check');
  const result = await applyDialogStart({count: '3', start: args => registered.handles.get('apply')({}, args)});
  assert.equal(result.ok, true);
  assert.deepEqual(registered.starts, [{n: 3, mode: 'chrome', applyMode: 'check', checkFirst: true}]);
});

test('a saved Background automation starts the hidden browser\'s runner (no extension needed: it carries its own copy)', async () => {
  const registered = register('fill');
  const result = await applyDialogStart({count: '2', start: args => registered.handles.get('apply')({}, args)});
  assert.equal(result.ok, true);
  assert.deepEqual(registered.starts, [{n: 2, mode: 'background', applyMode: 'fill', checkFirst: true}]);
});

test('the first-choice gate holds Start, then the main process reads the mode chosen in it', async () => {
  const registered = register('check', {chosen: false});
  const send = () => registered.handles.get('apply')({}, {n: 2, mode: 'settings'});
  assert.equal((await send()).needsApplyChoice, true);
  assert.deepEqual(registered.starts, []);
  registered.setSettings({apply: {mode: 'check', chosenAt: '2026-10-28T01:00:00.000Z'}});
  assert.equal((await send()).ok, true);
  assert.deepEqual(registered.starts, [{n: 2, mode: 'chrome', applyMode: 'check'}]);
});

test('invalid counts and cancel do not start a job batch', async () => {
  const registered = register('check');
  for (const count of ['0', '11', '1.5', '']) {
    const result = await applyDialogStart({count, start: args => registered.handles.get('apply')({}, args)});
    assert.equal(result.ok, false, count);
  }
  const cancelled = await applyDialogStart({count: '3', cancelled: true, start: args => registered.handles.get('apply')({}, args)});
  assert.equal(cancelled.cancelled, true);
  assert.deepEqual(registered.starts, []);
});

test('a second Start while the first batch is in flight cannot dispatch another batch', async () => {
  const gate = createApplyStartGate();
  let releaseFirst, starts = 0;
  const first = gate.run(() => new Promise(resolve => { starts++; releaseFirst = resolve; }));
  assert.equal(gate.isStarting(), true);
  assert.deepEqual(await gate.run(async () => { starts++; return {ok: true}; }), {ignored: true});
  assert.equal(starts, 1);
  releaseFirst({ok: true});
  assert.deepEqual(await first, {ok: true});
  assert.equal(gate.isStarting(), false);
  assert.deepEqual(await gate.run(async () => { starts++; return {ok: true}; }), {ok: true});
  assert.equal(starts, 2);
});

test('the dialog: count, the shared mode cards, a native Close, one primary button; no saved-mode badge or mode paragraph', () => {
  const html = read('renderer/index.html');
  const at = html.indexOf('<dialog id="apply-dialog">'), dialog = html.slice(at, html.indexOf('</dialog>', at));
  assert.match(dialog, /<form method="dialog" id="apply-form">/);
  assert.match(dialog, /<button class="secondary" value="cancel">Close<\/button>/);
  assert.match(dialog, /id="apply-n" type="number" min="1" max="10"/);
  assert.match(dialog, /id="apply-mode-cards"/);
  // Why (8 Nov 2026, [fa] 2/2): a Full automation batch's check panel replaces the form while it shows (apply-check.css), so each view has one primary button.
  const panelAt = dialog.indexOf('id="apply-check"'), panel = dialog.slice(panelAt, dialog.indexOf('id="apply-start-banner"'));
  assert.equal((dialog.replace(panel, '').match(/class="primary"/g) || []).length, 1);
  assert.equal((panel.match(/class="primary"/g) || []).length, 1, 'the check panel: Cancel and one "Apply to N jobs"');
  assert.match(panel, /id="apply-check-cancel">Cancel<\/button>/, 'the cancel action has a translated fallback before the panel paints');
  assert.ok(dialog.indexOf('id="apply-n"') < dialog.indexOf('id="apply-mode-cards"'), 'how many jobs first: the dialog is about applying');
  assert.doesNotMatch(dialog + read('renderer/components.css'), /apply-mode-description|is-apply-saved-badge|apply-mode-summary/);
  assert.match(read('renderer/pages/jobs-apply.js'), /modeCards\(picked, pick/, 'the preselected card is this batch\'s pick (it opens on the last batch\'s, owner 3 Dec 2026)');
});

test('the tailoring choice is removed from the split confirmation while the held batch is active', () => {
  const check = read('renderer/pages/apply-check.js');
  assert.match(check, /\$\('apply-tailor-row'\)\.hidden = on/, 'active check and split states hide the original editable choice');
});

test('the window cannot start the hidden browser by naming its runner: only the saved mode reaches it', async () => {
  const {handles, starts} = register('check');
  const result = await handles.get('apply')(null, {n: 1, mode: 'background', applyMode: 'auto'});
  assert.equal(result.ok, false);
  assert.deepEqual(starts, []);
});

// Owner's screenshot (28 Oct 2026): "Could not start applying: Error invoking remote method 'apply': Error: This job is not eligible…" showed Electron's own wrapper.
test('a start that fails as a call (not a refusal) shows the reason without Electron\'s IPC wrapper', async () => {
  const wrapped = new Error("Error invoking remote method 'apply': Error: An object could not be cloned.");
  const result = await applyDialogStart({count: 1, start: async () => { throw wrapped; }});
  assert.equal(result.ok, false);
  assert.equal(result.error, 'Could not start applying: An object could not be cloned. Try again in a moment.');
  assert.doesNotMatch(result.error, /remote method|^Error/);
});

test('a queued batch is a toast to Sessions and the dialog closes; a refusal stays in the dialog as its error (owner screenshots, 28 Oct 2026)', () => {
  assert.deepEqual(applyDialogOutcome({ok: true, message: '2 applications queued.'}), {close: true, toast: {title: 'Applying started', body: '2 applications queued.', target: {view: 'sessions'}, tone: 'good'}});
  assert.deepEqual(applyDialogOutcome({ok: false, error: 'Download the browser first.'}), {close: false, error: 'Download the browser first.'});
  assert.equal(applyDialogOutcome(undefined).close, false);
  assert.match(applyDialogOutcome({}).error, /Try again/);
});

test('a partial batch with per-job outcomes stays open so skipped and failed jobs remain inspectable', () => {
  const outcomes = [
    {url: 'https://jobs.example.test/1', title: 'Fictional Pilot', company: 'Example Air', status: 'started', reason: ''},
    {url: 'https://jobs.example.test/2', title: 'Fictional First Officer', company: 'Example Air', status: 'ineligible', reason: 'Required credential missing.'},
    {url: 'https://jobs.example.test/3', title: 'Fictional Captain', company: 'Example Air', status: 'failed', reason: 'The application kit could not be saved.'},
  ];
  assert.deepEqual(applyDialogOutcome({ok: true, message: '1 application queued.', outcomes}), {close: false, outcomes});
  assert.deepEqual(applyDialogOutcome({ok: false, error: 'No applications were started.', outcomes}), {close: false, outcomes});
  assert.equal(applyDialogOutcome({ok: false, code: 'BACKGROUND_BROWSER_MISSING', error: 'Download Jobadabra\'s browser first.', outcomes}).browserOffer, true, 'the download offer survives when failed rows are shown');
});

test('an all-started batch still closes to the Sessions toast when its outcome list has no skips or failures', () => {
  const result = applyDialogOutcome({ok: true, message: '2 applications queued.', outcomes: [
    {url: 'https://jobs.example.test/1', status: 'started'}, {url: 'https://jobs.example.test/2', status: 'started'},
  ]});
  assert.deepEqual(result, {close: true, toast: {title: 'Applying started', body: '2 applications queued.', target: {view: 'sessions'}, tone: 'good'}});
});

test('while a batch starts the dialog shows its strip and no spinner row: the strip is in the markup, hidden until then, and the page never asks for a waiting message', () => {
  assert.match(read('renderer/index.html'), /id="apply-progress"[^>]*hidden/);
  assert.doesNotMatch(read('renderer/pages/jobs-apply.js'), /'waiting'/);
});


test('drafting progress has its own wrapping status; it never becomes the primary button label', () => {
  assert.match(read('renderer/index.html'), /id="apply-start-status"[^>]*role="status"/);
  assert.match(read('renderer/pages/jobs-apply.js'), /onApplyProgress[^\n]*apply-start-status/);
  assert.doesNotMatch(read('renderer/pages/jobs-apply.js'), /onApplyProgress[^\n]*apply-go/);
});

// Owner, 3 Dec 2026 (a tester saw "How should Jobadabra apply for you?" open on top of "Apply to jobs"): "we should just remove the 'How should Jobadabra apply for you?'
// popup/step from the batch and keep it separated only for single job apply". Replaces the 7 Nov rule that held the batch's pick back for the first-choice gate.
test('the tester\'s case: with no mode saved, a batch starts in its own pick and the first-Apply step never opens; one job still asks first', async () => {
  const registered = register('check', {chosen: false});
  const result = await applyDialogStart({count: '3', pick: 'check', start: args => registered.handles.get('apply')({}, args)});
  assert.notEqual(result.needsApplyChoice, true, 'the batch window is the only question');
  assert.equal(result.ok, true);
  assert.deepEqual(registered.starts, [{n: 3, mode: 'chrome', applyMode: 'check', checkFirst: true, pick: 'check'}]);
  assert.deepEqual(registered.saves, [], 'Settings was not written');
  const one = await registered.handles.get('applyOne')({}, 'https://jobs.example.test/a', {});
  assert.equal(one?.needsApplyChoice, true, 'a single job still asks "How should Jobadabra apply for you?" until a mode is saved');
  const bare = await registered.handles.get('apply')({}, {n: 1, mode: 'settings'});
  assert.equal(bare?.needsApplyChoice, true, 'a batch call with no pick (not from the window) is still held');
  assert.doesNotMatch(read('renderer/pages/jobs-apply.js'), /applyChosen/, 'the batch window no longer looks at the first choice');
});

test('a remembered Full automation pick asks its confirmation before Start; declined, nothing starts; given in this open, it is not asked twice', async () => {
  const unconfirmed = {apply: {mode: 'check'}};
  let asked = 0;
  const declined = await confirmBeforeStart({mode: 'auto', settings: unconfirmed, confirm: async () => { asked++; return false; }});
  assert.deepEqual([declined.ok, asked], [false, 1], 'the confirmation was asked and declined');
  const yes = await confirmBeforeStart({mode: 'auto', settings: unconfirmed, confirm: async () => { asked++; return true; }, now: () => new Date('2026-12-03T10:00:00Z')});
  assert.deepEqual([yes.ok, yes.autoConfirmedAt, asked], [true, '2026-12-03T10:00:00.000Z', 2]);
  assert.deepEqual(await confirmBeforeStart({mode: 'auto', autoConfirmedAt: yes.autoConfirmedAt, settings: unconfirmed, confirm: async () => assert.fail('asked twice')}), {ok: true, autoConfirmedAt: yes.autoConfirmedAt, linkedinConfirmedAt: ''});
  assert.deepEqual(await confirmBeforeStart({mode: 'check', settings: unconfirmed, confirm: async () => assert.fail('Standard asks nothing')}), {ok: true, autoConfirmedAt: '', linkedinConfirmedAt: ''});
  const page = read('renderer/pages/jobs-apply.js'), asks = page.indexOf('confirmBeforeStart({mode: picked');
  assert.ok(asks > 0 && asks < page.indexOf('await browserForApply(picked)') && asks < page.indexOf('result = await applyDialogStart('), 'the page asks before browser preparation and batch dispatch');
  assert.match(page.slice(asks, asks + 300), /if \(!ready\.ok\) return;/, 'a declined confirmation returns before Start: pilot.apply is never called');
});

test('the batch window opens on the last batch\'s pick, Standard the first time, and never on an unbuilt or unreadable value', () => {
  const box = new Map(), storage = {getItem: key => box.get(key) ?? null, setItem: (key, value) => box.set(key, value)};
  assert.equal(openingMode(storage), 'check', 'first batch: Standard automation');
  rememberPick('fill', storage);
  assert.equal(openingMode(storage), 'fill');
  rememberPick('nonsense', storage);
  assert.equal(openingMode(storage), 'fill', 'an unbuilt mode is never remembered');
  const broken = {getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }};
  assert.equal(openingMode(broken), 'check');
  assert.doesNotThrow(() => rememberPick('fill', broken));
  assert.match(read('renderer/pages/jobs-apply.js'), /rememberPick\(picked\)/, 'a started batch is remembered');
});

// Apply to jobs… from the Jobs list's Select mode (owner, 7 Dec 2026): the ticked jobs go with the start; the best-N dialog sends none.
test('applyDialogStart passes the ticked jobs only when there are some', async () => {
  const sent = [];
  const start = options => { sent.push(options); return {ok: true}; };
  await applyDialogStart({count: 2, jobCodes: ['a', 'b'], start});
  await applyDialogStart({count: 3, start});
  assert.deepEqual(sent[0].jobCodes, ['a', 'b']);
  assert.equal('jobCodes' in sent[1], false);
});

test('a single started application links to its exact application in Applying', () => {
  const result = {ok: true, sessions: ['owned-sre'], outcomes: [{status: 'started', session: 'owned-sre'}]};
  assert.deepEqual(applyDialogOutcome(result).toast.target, {view: 'sessions', session: 'owned-sre'});
  assert.deepEqual(applyDialogOutcome({...result, sessions: ['a', 'b'], outcomes: [{status: 'started', session: 'a'}, {status: 'started', session: 'b'}]}).toast.target, {view: 'sessions'});
});
