// The stored run after the person did a site's check on the held page (lib/check-resume.js): it goes on for their own Submit, and what the site answered is counted and reported.
import {liveCard} from '../../../renderer/live-card.js';
import {drawerStatus} from '../../../renderer/drawer-status.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {checkEnd, createCheckFlow, goesOnByItself, lookAgain, wentOn} from '../../../lib/check-resume.js';
import {continueApplication} from '../../../lib/continue-application.js';

const URL_ = 'https://jobs.example.test/held', CONFIG = {mode: 'auto', chosenAt: 'chosen', autoConfirmedAt: 'confirmed', auto: {waitMin: 0}};
async function rig() {
  const app = {id: 'app', url: URL_, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], records = new Map(), logged = [], fields = [], notices = [];
  const call = async (_storage, entity, method, args) => ({
    'applications.get': () => app, 'applications.section': () => sections.get(args.name) || '', 'applications.set_section': () => { sections.set(args.name, args.markdown); },
    'events.list': () => events, 'events.add': () => { events.push(args); },
  })[`${entity}.${method}`]?.() ?? null;
  const now = () => 1e12, store = createBackgroundApplyStore({}, {call, now, realNow: now, uuid: () => 'attempt'});
  const terminals = {list: () => [...records.values()], byUrl: () => null, record: id => records.get(id), report: () => {}, startForm: item => { const record = {...item, startedAt: new Date(now()).toISOString()}; records.set(item.id, record); return record; }, sessionFor: () => null};
  const controller = createBackgroundApplyController({}, {store, now, started: 0, config: () => CONFIG, uuid: () => 's1', terminals, browser: {ready: () => true, start: async () => ({owner: 'o1'})},
    stop: () => false, reader: {busy: () => false, take: () => null, takeEnded: () => []}, port: 1, token: () => 'fictional', notify: (...args) => notices.push(args), log: (_, words, more) => { logged.push(words); fields.push([words, more]); }});
  await controller.enqueue([app], 'auto');
  await controller.handle({action: 'poll', owner: 'o1'});
  const tell = payload => controller.handle({owner: 'o1', session: 's1', ...payload});
  return {store, tell, logged, fields, notices, shown: () => records.get('s1').background, saved: () => store.read(URL_)};
}

test('a solved check: the same run goes on, for the person\'s own Submit; asked again is counted and said', async () => {
  const r = await rig();
  await r.tell({action: 'manual', reason: 'captcha_preflight'});
  assert.equal((await r.tell({action: 'check-passed', solved: true})).ok, true);
  const {state, mode, autoConfirmedAt, manualOverride, session} = await r.saved();
  assert.deepEqual([state, mode, autoConfirmedAt, manualOverride, session], ['preflight', 'fill', '', false, 's1'], 'never Full automation after a check');
  await r.tell({action: 'manual', reason: 'captcha_preflight'});
  assert.deepEqual([r.shown().reason, r.shown().check], ['captcha_preflight', {again: 1, solved: true}]);
  assert.equal((await r.tell({action: 'check-still', acted: false})).ok, true);
  assert.deepEqual(r.shown().check, {again: 1, solved: true}, 'the site loaded its page again by itself: not counted');
  await r.tell({action: 'check-still'});
  assert.deepEqual(r.shown().check, {again: 2, solved: false}, 'a new page that still asks is never called solved');
  assert.equal((await r.tell({action: 'check-passed', solved: false})).ok, true, 'asked twice, then the person passes it: the count never refuses a pass');
  assert.deepEqual([r.shown().state, r.shown().check.again], ['preflight', 2]);
  const later = await rig();
  await later.tell({action: 'manual', reason: 'captcha_preflight'});
  await later.tell({action: 'check-passed', solved: false});
  await later.tell({action: 'manual', reason: 'incomplete_or_uncertain'});
  assert.equal(later.shown().check, undefined, 'past the check, its story ends');
  assert.deepEqual(r.logged.filter(line => line.startsWith('check:')), ['check: solved by the person, the fill goes on', 'check: a hand-over arrived after the pass', 'check: the filling did not go on', 'check: a new page still asks for it, solving was not seen', 'check: no longer on the page, the fill goes on']);
});

// Why (22 Dec 2026, A200): CI showed a passed check held again by a hand-over nobody could name. This line names it when it happens; the hold is as before.
test('a check hand-over after the accepted pass is written down with who posted it, and still holds as before', async () => {
  const r = await rig(), late = 'check: a hand-over arrived after the pass';
  await r.tell({action: 'manual', reason: 'captcha_preflight', post: 'first read', run: 'w1'});
  assert.equal(r.logged.includes(late), false, 'the first hand-over is not late');
  await r.tell({action: 'check-passed', solved: false});
  await r.tell({action: 'manual', reason: 'captcha_preflight', post: 'judge', run: 'w1'});
  assert.deepEqual(r.fields.filter(([words]) => words === late).map(([, more]) => more), [{session: 's1', reason: 'captcha_preflight', post: 'judge', run: 'w1', msSincePass: 0, reopened: false}]);
  assert.deepEqual([r.shown().reason, r.shown().manualOverride, r.shown().check], ['captcha_preflight', true, {again: 1, solved: false}], 'held, as before');
  const old = await rig();
  await old.tell({action: 'manual', reason: 'captcha_runtime'});
  await old.tell({action: 'check-passed', solved: true});
  await old.tell({action: 'manual', reason: 'captcha_runtime'});
  assert.equal(old.fields.find(([words]) => words === late)[1].post, 'untagged', 'a post that does not say is named so');
});

test('a pressed, stopped, cancelled or asked application never goes on, nor a sign-in wall (its own change)', () => {
  const held = {manualOverride: true, mode: 'auto', state: 'needs_user_handoff'};
  for (const state of [{...held, reason: 'captcha_runtime', attempt: 'a'}, {...held, reason: 'captcha_runtime', submittedAt: 1},
    ...['stopped', 'cancelled', 'submission_outcome_unknown', 'incomplete_or_uncertain', 'linkedin_signed_out', 'sign_in_required'].map(reason => ({...held, reason})), null])
    assert.equal(wentOn(state), null);
  assert.equal(wentOn({...held, reason: 'captcha_runtime'}).state, 'filling');
  const asked = {...held, reason: 'captcha_runtime', check: {again: 2}};
  assert.deepEqual([wentOn(asked).state, goesOnByItself(asked)], ['filling', false], 'a pass still goes on; the notice says the site keeps asking');
});

test('the report: went on, asked again after it was solved, still asked with no solving seen, or the person\'s own end', () => {
  const sent = [], flow = createCheckFlow({route: () => 'sqlite', start: (name, route) => ({step: step => sent.push([name, route, step]), end: (...end) => sent.push(end)})});
  flow.passed('s1', true); flow.seen('s1', {state: 'filling'}); flow.seen('s1', {state: 'ready_for_review'}); flow.seen('s1', {state: 'ready_for_review'});
  assert.deepEqual(sent, [['check', 'sqlite', 'solved'], ['check', 'sqlite', 'fill'], ['ok', undefined]]);
  const end = (reason, check) => checkEnd({state: 'needs_user_handoff', reason, check}).slice(0, 2);
  assert.deepEqual([end('captcha_runtime', {solved: true}), end('captcha_runtime', {solved: false}), end('cancelled'), end('no_form')], [['failed', 'check-again'], ['handoff', 'still-asked'], ['cancelled', ''], ['failed', 'no-form']]);
});

test('Try again on a held check: the same open page is looked at, also after it was asked twice; a gone page or a silent browser changes nothing', async () => {
  const r = await rig();
  await r.tell({action: 'manual', reason: 'captcha_preflight'});
  await r.tell({action: 'check-still'});
  await r.tell({action: 'check-still'});
  const looked = [], browser = pages => () => ({sessionsWithPage: async () => pages, checkLook: async id => { looked.push(id); }});
  const askAgain = item => r.store.afterCheck(item.url, item.id, 'o1', {retry: true}), item = {id: 's1', url: URL_}, kept = await r.saved();
  assert.equal(await lookAgain(item, kept, {askAgain, browser: browser(new Set())}), null, 'page gone: the usual way goes on');
  // A331: a silent browser's refusal says so in its code (lib/fill-again.js wakes it once and words it)
  assert.deepEqual(await lookAgain(item, kept, {askAgain, browser: browser(null)}), {ok: false, busy: true, code: 'browser-silent'});
  assert.equal((await lookAgain(item, kept, {askAgain, browser: browser(new Set(['s1']))})).how, 'running');
  assert.deepEqual([looked, (await r.saved()).check], [['s1'], {again: 0, solved: false}]);
  assert.equal((await r.tell({action: 'check-passed', solved: true})).ok, true, 'and it may go on again');
  for (const not of [{attempt: 'a', check: {again: 2}}, {check: {again: 1}}, {}])
    assert.equal(await lookAgain(item, {manualOverride: true, reason: 'captcha_runtime', ...not}, {askAgain, browser: browser(new Set(['s1']))}), null);
});


// A115, then A172 (owner, 22 Dec 2026, approving the toast picture: "Yes, ship it"): the notice at a check is the employer and the check, with no sentence. What it used to say,
// who presses Send, is what the drawer says at that moment (coordinator 27: "move the assertion there"): the run goes on, then (asked twice) the Submit is theirs.
test('the notice at a check is the employer and the check; the drawer says the run goes on, then (asked twice) that the Submit is theirs', async () => {
  const r = await rig();
  const drawer = () => { const background = r.shown(), said = drawerStatus({background, card: liveCard(background)}); return said.text; };
  await r.tell({action: 'manual', reason: 'captcha_runtime'});
  assert.match(r.notices.at(-1)[0], /: the site has a check$/);
  assert.equal(r.notices.at(-1)[1], '');
  assert.match(drawer(), /Solve the check, then Jobadabra goes on\. You press Send\.$/);
  for (let asked = 0; asked < 2; asked++) {
    await r.tell({action: 'check-passed', solved: true});
    await r.tell({action: 'manual', reason: 'captcha_runtime'});
  }
  assert.match(r.notices.at(-1)[0], /: the site has a check$/);
  assert.match(drawer(), /After the check, use the page's own Submit\.$/);
});

// A form the A200 race left held (the check passed, then handed over again), after the restart an update brings: its page is gone, and Continue fills it.
test('a solved check left held by a late hand-over: once its page is gone, Continue goes on with it', async () => {
  const r = await rig();
  await r.tell({action: 'manual', reason: 'captcha_preflight'});
  await r.tell({action: 'check-still'});
  await r.tell({action: 'check-passed', solved: false});
  await r.tell({action: 'manual', reason: 'captcha_preflight'});
  const item = {id: 's1', url: URL_}, kept = await r.saved(), went = [];
  assert.deepEqual([kept.manualOverride, kept.check], [true, {again: 2, solved: false}], 'held, as seen');
  const browser = () => ({sessionsWithPage: async () => new Set()});
  const controller = {canQueue: async () => ({ok: true}), heldParts: {store: r.store, browser, reopen: async (_, state) => went.push(['reopen', state.state]),
    askAgain: other => r.store.afterCheck(other.url, other.id, 'o1', {retry: true})}};
  const answer = await continueApplication(item, {kept, refill: {mode: 'fill', capped: ''}, controller, fresh: async () => { went.push(['fresh']); return {ok: true}; }});
  assert.equal(answer.ok, true);
  assert.deepEqual(went, [['reopen', 'queued']], 'the same run is queued again and its page opened');
});

// A form already held for the invisible check's corner badge (A221), after the restart its update brings: Continue fills it again in the same run, for the person's own Submit.
test('a form held at a check in a filled form: once its page is gone, Continue fills it again', async () => {
  const r = await rig();
  await r.tell({action: 'manual', reason: 'captcha_runtime'});
  const item = {id: 's1', url: URL_}, kept = await r.saved(), went = [];
  assert.deepEqual([kept.manualOverride, kept.reason, kept.maxAutomation], [true, 'captcha_runtime', 'background']);
  const controller = {canQueue: async () => ({ok: true}), heldParts: {store: r.store, browser: () => ({sessionsWithPage: async () => new Set()}), reopen: async (_, state) => went.push([state.session, state.state, state.mode]),
    askAgain: other => r.store.afterCheck(other.url, other.id, 'o1', {retry: true})}};
  assert.equal((await continueApplication(item, {kept, refill: {mode: 'fill', capped: 'captcha'}, controller, fresh: async () => { went.push(['fresh']); return {ok: true}; }})).ok, true);
  assert.deepEqual(went, [['s1', 'queued', 'fill']]);
});
