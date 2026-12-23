// A scheduled run (Ready to send, Apply for me) is reported once, when its forms are done, and its forms say nothing one by one (lib/scheduled-report.js; owner, 13 Dec 2026, approved flow:
// "One message, not one per job. None when nothing changed"). Fictional jobs, fake senders: nothing here reaches a person, a browser or a site.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {completionText} from '../../../i18n/completion-notices.js';
import {scheduledLine, scheduledTarget, scheduledWords} from '../../../i18n/scheduled-words.js';
import {createAppNotify} from '../../../lib/app-notify.js';
import {createAppliedMessage} from '../../../lib/applied-message.js';
import {pack} from '../../../lib/apply-readiness.js';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {notice} from '../../../lib/run-history.js';
import {createScheduledApply} from '../../../lib/scheduled-apply.js';
import {createScheduledReport, settled, STILL_MS} from '../../../lib/scheduled-report.js';
import {bookOf, isScheduled, noteSent, quietNotifier} from '../../../lib/scheduled-sessions.js';
import * as terminals from '../../../lib/terminals.js';
import {createWaitingMessage} from '../../../lib/waiting-message.js';
import {runPill} from '../../../renderer/run-status.js';
import {runTone} from '../../../renderer/toast-tone.js';
import {clean, plan} from '../../../renderer/targets.js';

const APP = Date.parse('2026-12-14T08:00:00Z'), NINE = Date.parse('2026-12-14T09:00:00Z');
const READ = {eligible: true, captcha: false, login: false, accountCreation: false, simple: true, why: '', questions: ['Notice period'], match: {missing: [], unjudged: 0, unnamed: 0}};   // words-ok: our own read's fields
const AUTO = pack(READ), NEEDS = pack({...READ, match: {missing: [{label: 'Salary'}], unjudged: 0, unnamed: 0}});
const job = (n, check = '') => ({url: `https://jobs.example.com/${n}`, code: `J${n}`, title: `Role ${n}`, company: 'Example', status: 'unreviewed', fit: 80, posted_at: '', apply_readiness: check});
const urlOf = n => job(n).url;

// One app profile: its settings, its Applying list, its run history and what went out by e-mail and Telegram. `restart()` is the same profile in a new run of the app.
function world({jobs = []} = {}) {
  const at = {now: NINE, settings: {}, sessions: new Map(), jobs, runs: [], mails: [], bots: [], broken: false};
  const storage = {settings: () => at.settings, saveSettings: patch => { at.settings = {...at.settings, ...JSON.parse(JSON.stringify(patch))}; }, secret: () => ''};
  const sessions = {list: () => [...at.sessions.values()], get: id => at.sessions.get(id) || null, record: id => at.sessions.get(id) || null, byUrl: url => [...at.sessions.values()].filter(each => each.url === url).pop() || null};
  const make = started => createScheduledReport(storage, {list: async () => { if (at.broken) throw new Error('engine'); return {jobs: at.jobs}; }, sessions, started, clock: () => at.now, log: () => {},
    addRun: run => at.runs.unshift(run), channels: () => ['email', 'app', 'telegram'], sendEmail: async mail => { at.mails.push(mail); return true; }, sendTelegram: async text => { at.bots.push(text); return true; }});
  const put = (n, state, mode = 'fill', extra = {}) => at.sessions.set(`s${n}`, {id: `s${n}`, url: urlOf(n), startedAt: new Date(at.now + 1).toISOString(), outcome: '', background: {mode, state}, ...extra});
  const move = (n, state, reason = '') => { const held = at.sessions.get(`s${n}`); held.background = {...held.background, state, reason}; };
  return {at, storage, sessions, put, move, report: make(APP), restart: started => make(started)};
}
const begin = (w, kind, ns) => { const run = w.report.expect(kind, ns.map(n => job(n))); for (const n of ns) w.put(n, 'queued', kind === 'apply' ? 'auto' : 'fill'); w.report.began(run, ns.map(urlOf)); return run; };

test('a run of 3 gives one report, and only once all 3 forms are filled', async () => {
  const w = world({jobs: [job(1), job(2), job(3), job(4, AUTO), job(5, AUTO), job(6, AUTO), job(7, NEEDS), job(8, NEEDS), job(9, NEEDS), job(10, NEEDS), job(11)]});
  begin(w, 'ready', [1, 2, 3]);
  await w.report.look();
  w.move(1, 'ready_for_review'); w.move(2, 'ready_for_review'); w.move(3, 'filling');
  w.at.now += 6 * 3600e3;   // however long it takes: no wait ends a run
  await w.report.look();
  assert.deepEqual([w.at.runs.length, w.at.mails.length, w.at.bots.length], [0, 0, 0]);
  w.move(3, 'ready_for_review');
  await w.report.look(); await w.report.look();
  assert.equal(w.at.runs.length, 1);
  assert.deepEqual(w.at.runs[0].tally, {unsure: 0, ready: 3, sent: 0, auto: 3, needs: 4});
  assert.deepEqual(w.at.runs[0].jobs.map(each => each.group), ['ready', 'ready', 'ready', 'auto', 'auto', 'auto', 'needs', 'needs', 'needs', 'needs'], 'the jobs behind the numbers, for its panel');
  assert.deepEqual(runPill(w.at.runs[0]).slice(0, 2), ['Completed', 'good'], 'its Recent activity row, never "No result"');
  const said = notice(w.at.runs[0], 'en');
  assert.deepEqual([said.title, said.body], ['3 forms are ready for you to submit', '3 more jobs can be applied automatically. 4 need something from you.']);
  assert.deepEqual(w.at.mails.map(mail => [mail.subject, mail.text, mail.mail]), [[said.title, said.body, 'app-ready']]);
  assert.deepEqual(w.at.bots, [`${said.title}\n${said.body}`]);
});

test('the row says where the run was: our servers only when they did every job of it', async () => {
  const whereOf = async onServer => {
    const w = world({jobs: [job(1), job(2)]}), run = w.report.expect('apply', [job(1), job(2)]);
    for (const n of [1, 2]) w.put(n, 'cloud', 'auto');
    w.report.began(run, onServer.map(urlOf), {server: true});
    w.at.settings.scheduledReport.items = [1, 2].map(n => w.at.settings.scheduledReport.items.find(item => item.url === urlOf(n)) || {run, kind: 'apply', id: `s${n}`, url: urlOf(n), code: `J${n}`, sent: false});
    for (const n of [1, 2]) { noteSent(w.storage, `s${n}`, w.sessions); w.at.sessions.delete(`s${n}`); }   // a confirmed press marks the job Applied, which takes it off the list before the report
    await w.report.look();
    return w.at.runs.map(run => run.where);
  };
  assert.deepEqual([await whereOf([1, 2]), await whereOf([1]), await whereOf([])], [['cloud'], ['mac'], ['mac']]);
});

test('with the daily message a run sends nothing by itself, but a Submit the site did not confirm goes at once, at most one an hour', async () => {
  const w = world();
  w.at.settings.dailyMessage = {joins: {email: true, telegram: true}};
  begin(w, 'ready', [1]); w.move(1, 'ready_for_review'); await w.report.look();
  assert.deepEqual([w.at.runs.length, w.at.mails.length, w.at.bots.length], [1, 0, 0], 'the record and its notice on this computer stay');
  const unsure = n => { begin(w, 'apply', [n]); w.move(n, 'needs_user_handoff', 'submission_outcome_unknown'); return w.report.look(); };
  w.at.now += 3600e3; await unsure(2);
  assert.deepEqual(w.at.mails.map(mail => [mail.subject, mail.text, mail.mail]), [['1 application may have been sent: check it', '1 application may have been sent: check it', 'app-needs-you']]);
  assert.equal(w.at.bots.length, 1);
  w.at.now += 600e3; await unsure(3);
  assert.equal(w.at.mails.length, 1, 'ten minutes later: the daily message has it');
  w.at.now += 3600e3; await unsure(4);
  assert.deepEqual([w.at.mails.length, w.at.bots.length], [2, 2]);
  assert.match(w.at.mails[1].subject, /^1 application/, 'only what is new');
});

test('one channel joined, the other not: only the other still gets the run', async () => {
  const w = world();
  w.at.settings.dailyMessage = {joins: {email: true}};
  begin(w, 'ready', [1]); w.move(1, 'ready_for_review'); await w.report.look();
  assert.deepEqual([w.at.mails.length, w.at.bots.length], [0, 1]);
});

test('nothing new since the last report: no report; a refilled place is new', async () => {
  const w = world({jobs: [job(4, NEEDS)]});
  begin(w, 'ready', [1]); w.move(1, 'ready_for_review'); await w.report.look();
  assert.equal(w.at.runs.length, 1);
  w.at.now += 8 * 3600e3; begin(w, 'ready', []); await w.report.look();
  assert.equal(w.at.runs.length, 1, 'the same form waits, the same job needs an answer');
  assert.deepEqual(bookOf(w.storage).runs, []);
  w.at.sessions.get('s1').outcome = 'submitted'; w.at.now += 16 * 3600e3;
  begin(w, 'ready', [2]); w.move(2, 'ready_for_review'); await w.report.look();
  assert.deepEqual(w.at.runs.map(run => run.tally.ready), [1, 1]);
});

test('Apply for me counts as sent only what the site confirmed; a captcha and a press without an answer need the person', async () => {
  const w = world();
  begin(w, 'apply', [1, 2, 3]);
  const applied = createAppliedMessage(w.storage, {channels: () => ['email'], sendEmail: async () => assert.fail('the run reports it'), setTimer: () => assert.fail('no mail of its own'), log: () => {}});
  w.move(1, 'receipt_confirmed'); applied.add({id: 's1', title: 'Role 1', company: 'Example'});
  w.at.sessions.delete('s1');   // marked Applied: it leaves the list
  w.move(2, 'manual_submit_required', 'captcha_runtime'); w.move(3, 'submitting');   // words-ok: our own hand-off reason id
  await w.report.look();
  assert.equal(w.at.runs.length, 0, 'one press still waits for its answer');
  w.move(3, 'needs_user_handoff', 'submission_outcome_unknown');
  await w.report.look();
  assert.deepEqual(w.at.runs[0].tally, {unsure: 1, ready: 0, sent: 1, auto: 0, needs: 1});
  assert.equal(w.at.mails[0].mail, 'app-applied');
  assert.equal(w.at.mails[0].text, '1 application may have been sent: check it. 1 job needs something from you.');
});

test('a run cut off by a quit gives one report, after its forms were handed over, and claims no form', async () => {
  const w = world();
  begin(w, 'ready', [1, 2]); w.move(1, 'ready_for_review'); w.move(2, 'filling');
  w.at.now += 3600e3;
  const later = w.restart(w.at.now);
  await later.look();
  assert.equal(w.at.runs.length, 0, 'the start-up sweep has not run yet');
  w.move(1, 'needs_user_handoff', 'app_closed');
  await later.look();
  w.move(2, 'needs_user_handoff', 'app_closed');
  await later.look(); await later.look();
  assert.deepEqual(w.at.runs.map(run => run.tally), [{unsure: 0, ready: 0, sent: 0, auto: 0, needs: 2}]);
  assert.equal(settled({startedAt: new Date(NINE).toISOString(), background: {state: 'ready_for_review'}}, NINE + 1), false);
});

test('both rows at the same time: one report, when the later one ended; a partner that stopped moving is not waited for', async () => {
  const both = () => { const w = world({jobs: [job(8, NEEDS), job(9, AUTO)]}); w.report.together(true); begin(w, 'apply', [1]); return w; };
  const w = both();
  w.move(1, 'receipt_confirmed'); createAppliedMessage(w.storage, {log: () => {}}).add({id: 's1'});
  await w.report.look();
  assert.equal(w.at.runs.length, 0, 'Ready to send is still being prepared');
  begin(w, 'ready', [2, 3]); w.report.together(false); w.move(2, 'ready_for_review'); w.move(3, 'filling');
  await w.report.look();
  assert.equal(w.at.runs.length, 0);
  w.move(3, 'ready_for_review'); await w.report.look(); await w.report.look();
  assert.deepEqual(w.at.runs.map(run => [run.kind, run.tally]), [['applyForMe', {unsure: 0, ready: 2, sent: 1, auto: 0, needs: 1}]]);
  assert.deepEqual([w.at.mails.length, w.at.bots], [1, ['1 application sent\n2 forms are ready for you to submit. 1 job needs something from you.']]);

  const hung = both();
  hung.move(1, 'receipt_confirmed'); createAppliedMessage(hung.storage, {log: () => {}}).add({id: 's1'});
  begin(hung, 'ready', [2]); hung.report.together(false); hung.move(2, 'queued');
  await hung.report.look();
  hung.at.now += STILL_MS - 1; hung.move(2, 'filling'); await hung.report.look();
  hung.at.now += STILL_MS - 1; await hung.report.look();
  assert.equal(hung.at.runs.length, 0, 'it moved, so the wait starts again');
  hung.at.now += 1; await hung.report.look();
  assert.deepEqual(hung.at.runs.map(run => run.tally.sent), [1]);
  hung.move(2, 'ready_for_review'); await hung.report.look();
  assert.deepEqual(hung.at.runs.map(run => [run.kind, run.tally.ready]), [['readyToSend', 1], ['applyForMe', 0]], 'the late one still speaks, once');
});

test('both due: the schedule says so before the first batch and ends it after the last', async () => {
  const calls = [], at = new Date(2026, 11, 14, 9, 3).getTime(), since = new Date(2026, 11, 14, 8).toISOString();
  const go = async (schedule, readyToldAt = since) => {
    calls.length = 0;
    const own = {setupDone: true, readyToldAt, schedule, scheduledApply: {ready: {since}, apply: {since}}};
    await createScheduledApply({settings: () => own, saveSettings: patch => Object.assign(own, patch)}, {online: async () => true, browserMissing: () => false, applyBatch: async () => ({}), list: async () => { calls.push('list'); return {jobs: []}; }, sessions: {list: () => [], byUrl: () => null}, canQueue: () => ({ok: true}),
      canRead: () => true, readiness: () => null, clock: () => at, log: () => {}, report: {together: on => calls.push(on), expect: () => 1, began: () => {}, step: () => {}, look: () => {}}}).check();
  };
  await go({ready: 1, apply: 1});
  assert.deepEqual([calls[0], calls.at(-1)], [true, false]);
  await go({ready: 1, apply: 0});
  assert.deepEqual(calls, [false, 'list', false]);
  await go({ready: 1, apply: 1}, '');
  assert.equal(calls[0], false, 'Ready to send does not run before the person was told, so nothing is joined');
});

test('a quit while the batch was starting: the applications it started are found, the others leave', async () => {
  const w = world();
  w.report.expect('ready', [job(1), job(2)]); w.put(1, 'needs_user_handoff');
  await w.report.look();
  assert.equal(w.at.runs.length, 0, 'the batch has not answered');
  await w.restart(w.at.now + 1000).look();
  assert.deepEqual(w.at.runs.map(run => run.tally.needs), [1]);
  assert.deepEqual(bookOf(w.storage).items.map(item => item.id), ['s1']);
});

test('a job list that cannot be read is tried again, then the report says what the app itself holds', async () => {
  const w = world({jobs: [job(4, NEEDS)]}); w.at.broken = true;
  begin(w, 'ready', [1]); w.move(1, 'ready_for_review');
  await w.report.look(); await w.report.look();
  assert.equal(bookOf(w.storage).runs.length, 1);
  await w.report.look();
  assert.deepEqual([bookOf(w.storage).runs.length, w.at.runs.map(run => run.tally)], [0, [{unsure: 0, ready: 1, sent: 0, auto: 0, needs: 0}]]);
});

test('the forms of a schedule are quiet from the start of the batch; the person\'s own still speak', () => {
  const w = world(), heard = [], say = quietNotifier(w.storage, (...args) => heard.push(args[0]));
  for (const id of ['s1', 'mine']) if (terminals.record(id)) terminals.remove(id);
  terminals.startForm({id: 's1', url: urlOf(1)}); terminals.startForm({id: 'mine', url: urlOf(2)});
  try {
    const run = w.report.expect('apply', [job(1)]);
    say('needs you', '', {view: 'sessions', session: 's1'});   // before the batch answered
    w.put(1, 'queued', 'auto'); w.report.began(run, [urlOf(1)]);
    say('filled', '', {view: 'sessions', session: 's1'}); say('applied', '', {view: 'jobs', job: 'J1'});
    assert.deepEqual(heard, []);
    say('my form', '', {view: 'sessions', session: 'mine'}); say('my job', '', {view: 'jobs', job: 'J2'}); say('a search', '', null);
    assert.deepEqual(heard, ['my form', 'my job', 'a search']);
    const timers = [], waiting = createWaitingMessage(w.storage, {setTimer: fn => timers.push(fn), channels: () => ['email'], sendEmail: async () => true, log: () => {}});
    waiting.add({id: 's1', title: 'Role 1', company: 'Example', note: 'x', open: () => true});
    assert.equal(timers.length, 0);
    waiting.add({id: 'mine', title: 'Role 2', company: 'Example', note: 'x', open: () => true});
    assert.equal(timers.length, 1);
    terminals.record('s1').background = {reason: 'opened_in_browser'};
    assert.equal(isScheduled(w.storage, 's1'), false, 'taken to their own browser: the person\'s from here');
  } finally { terminals.remove('s1'); terminals.remove('mine'); }
});

test('the real controller: a filled form of a schedule says nothing, the person\'s own form does', async () => {
  const w = world(), heard = [], hooks = await import('../../../lib/server-hooks.js');
  const controller = createBackgroundApplyController(w.storage, {store: {handoff: async (url, session) => ({mode: 'fill', state: 'needs_user_handoff', reason: 'stopped', session})}, browser: {start: async () => ({owner: 'o1'})},
    waiting: {add: () => {}}, config: () => ({}), log: () => {}, token: () => 'fictional', port: 1});
  terminals.startForm({id: 's1', url: urlOf(1)}); terminals.startForm({id: 'mine', url: urlOf(2)});
  for (const id of ['s1', 'mine']) terminals.record(id).background = {mode: 'fill', state: 'filling'};
  hooks.setNotifier(quietNotifier(w.storage, (title, body, target) => heard.push(target.session)));
  try {
    begin(w, 'ready', [1]);
    for (const session of ['s1', 'mine']) await controller.handle({owner: 'o1', session, action: 'manual', reason: 'stopped'});
  } finally { hooks.setNotifier(() => {}); terminals.remove('s1'); terminals.remove('mine'); }
  assert.deepEqual(heard, ['mine']);
});

test('the schedule marks its run before the batch and closes it after, also when the batch fails', async () => {
  const calls = [], settings = {setupDone: true, readyToldAt: '2026-12-13T08:00:00.000Z', schedule: {ready: 1}, scheduledApply: {ready: {since: new Date(2026, 11, 14, 8).toISOString()}}};
  const go = async applyBatch => {
    calls.length = 0;
    const own = {...settings}, storage = {settings: () => own, saveSettings: patch => Object.assign(own, patch)};
    await createScheduledApply(storage, {online: async () => true, browserMissing: () => false, applyBatch, list: async () => ({jobs: [{...job(1), kit: true, tailored: true, letter: true, stage: 'Kit ready'}]}), sessions: {list: () => [], byUrl: () => null}, canQueue: () => ({ok: true}), canRead: () => true,
      readiness: () => ({checkOne: async () => ({kit: {ok: true}, check: READ})}), clock: () => new Date(2026, 11, 14, 9, 3).getTime(), log: () => {},
      report: {expect: (kind, jobs) => { calls.push([kind, jobs.map(each => each.code)]); return 7; }, began: (run, urls) => calls.push([run, urls]), together: () => {}, step: () => {}, look: () => {}}}).check();
  };
  await go(async () => { calls.push('batch'); return {ok: true, outcomes: [{url: urlOf(1), status: 'started'}]}; });
  assert.deepEqual(calls, [['ready', ['J1']], 'batch', [7, [urlOf(1)]]]);
  await go(async () => { throw new Error('no browser'); });
  assert.deepEqual(calls, [['ready', ['J1']], [7, []]]);
});

test('one pop-up: the window in front is handed the run, a window behind gets the notice, and a click opens Ready to send', () => {
  const run = {id: 5, kind: 'readyToSend', ok: true, tally: {unsure: 0, ready: 1, sent: 0, auto: 0, needs: 0}, endedAt: new Date().toISOString()};   // clock: relative — announceRuns skips a run that ended over 5 minutes ago
  for (const focused of [true, false]) {
    let rows = []; const out = [];
    const app = createAppNotify({DEMO: false, Notification: {isSupported: () => false}, app: {}, targets: {clean}, getStorage: () => ({settings: () => ({displayLanguage: 'en'}), readText: () => JSON.stringify(rows)}), toWindow: (...args) => out.push(args), getWindow: () => ({isFocused: () => focused})});
    app.announceRuns(); rows = [run]; app.announceRuns(); app.announceRuns();
    assert.deepEqual(out.map(([channel]) => channel), [focused ? 'runEnded' : 'toast']);
    if (!focused) assert.deepEqual([out[0][1].title, out[0][1].body, out[0][1].target], ['1 form is ready for you to submit', '', {view: 'sessions', tab: 'ready'}]);
  }
  assert.deepEqual(plan({view: 'sessions', tab: 'ready'}), ['view:sessions', 'tab:ready']);
  assert.equal(clean({view: 'jobs', tab: 'ready'}).tab, undefined);
});

test('the words: a part with 0 is left out, plurals are right, in 7 languages', () => {
  assert.deepEqual(scheduledWords({sent: 3, needs: 4}), {title: '3 applications sent', body: '4 jobs need something from you.'});
  assert.deepEqual(scheduledWords({ready: 1, auto: 1, needs: 1}), {title: '1 form is ready for you to submit', body: '1 more job can be applied automatically. 1 needs something from you.'});
  assert.deepEqual(scheduledWords({sent: 3, ready: 2, needs: 4}), {title: '3 applications sent', body: '2 forms are ready for you to submit. 4 jobs need something from you.'});
  assert.deepEqual([{needs: 4}, {auto: 3, needs: 4}, {ready: 1, needs: 4}, {sent: 1}].map(tally => runTone({ok: true, tally})), ['warn', 'info', 'good', 'good']);
  assert.equal(scheduledLine({ready: 3, auto: 3, needs: 4}), '3 forms are ready for you to submit. 3 more jobs can be applied automatically. 4 need something from you');
  for (const locale of ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru']) for (const count of [1, 2, 5, 21]) {
    const {title, body} = scheduledWords({ready: count, auto: count, needs: count}, locale);
    assert.equal(title, completionText(locale, 'runReady', {count}));
    assert.doesNotMatch(`${title} ${body}`, /[{}]|run[A-Z]|undefined|\b0\b/, locale);
  }
});

test('pressed Submits with no confirmation have their own number: never sent, never among the jobs that need an answer', async () => {
  const w = world({jobs: [job(4, NEEDS)]});
  begin(w, 'apply', [1, 2, 3]);
  for (const n of [1, 2, 3]) w.move(n, 'needs_user_handoff', 'submission_outcome_unknown');
  await w.report.look();
  const [run] = w.at.runs, said = notice(run, 'en');
  assert.deepEqual(run.tally, {unsure: 3, ready: 0, sent: 0, auto: 0, needs: 1});
  assert.deepEqual([said.title, said.body], ['3 applications may have been sent: check them', '1 job needs something from you.']);
  assert.equal(runTone(run), 'warn');
  assert.equal(w.at.mails[0].mail, 'app-needs-you');
  assert.equal(scheduledWords({ready: 2, sent: 0, auto: 0, needs: 0}, 'en').title, '2 forms are ready for you to submit', 'a report saved before this number existed');
  begin(w, 'apply', []); await w.report.look();
  assert.equal(w.at.runs.length, 1, 'said once');
});

test('a run that waits for Jobadabra\'s browser says so in every language, and its click opens the row with the download', () => {
  for (const locale of ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru']) {
    const {title, body} = scheduledWords({waits: 1}, locale);
    assert.ok(title && /200/.test(body), locale);
    assert.match(scheduledLine({waits: 1}, locale), /Jobadabra/, locale);
  }
  assert.deepEqual(scheduledTarget({waits: 1}), {view: 'settings', section: 'automation'});
  assert.deepEqual(scheduledTarget({ready: 1}), {view: 'sessions', tab: 'ready'});
});

test('a run that could tailor no CV says that nothing was sent, and leads to the jobs', () => {
  for (const locale of ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru']) {
    const {title, body} = scheduledWords({untailored: 2}, locale);
    assert.ok(title && body && !/[{}]/.test(title + body), locale);
    assert.equal(scheduledLine({untailored: 2}, locale), title);
  }
  assert.deepEqual(scheduledTarget({untailored: 2}), {view: 'jobs'});
});

test('the report of a run on our servers says how many jobs still wait for their tailored CV; with none it does not', async () => {
  for (const [waits, body] of [[2, '2 jobs still wait for their tailored CV.'], [1, '1 job still waits for its tailored CV.'], [0, '']]) {
    const w = world({jobs: [job(1)]}), run = w.report.expect('apply', [job(1)]);
    w.put(1, 'cloud', 'auto'); w.report.began(run, [urlOf(1)], {server: true, waits});
    noteSent(w.storage, 's1', w.sessions); w.at.sessions.delete('s1');
    await w.restart(APP).look();   // the count is in the run's own record, so a restart keeps it
    assert.deepEqual([w.at.runs.length, notice(w.at.runs[0], 'en').body, w.at.runs[0].tally.waiting], [1, body, waits || undefined]);
    for (const locale of ['de', 'fr', 'it', 'es', 'ro', 'ru']) assert.equal(/\d/.test(notice(w.at.runs[0], locale).body), waits > 0, locale);
  }
});
