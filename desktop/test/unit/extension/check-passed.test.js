// A site's check the person did on a held page, seen by the extension (extension/check-passed.js): the same tab goes on, and only when the page shows it.
// Why (owner, 21 Dec 2026): "we should do all the things (even solving a captcha) within app". A fictional page and app; no browser, no AI call.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundSession} from '../../../../extension/background-session.mjs';
import {createCheckPassed, LOOKS, widgetIn} from '../../../../extension/check-passed.js';
import {msSinceOurMove, noteMove} from '../../../../extension/own-moves.js';

const parseMark = url => new URL(url).hash.match(/jobpilotto-fill=([^&]+)/)?.[1] || '', URL_ = 'https://jobs.example.test/a#jobpilotto-fill=s1';
/** A held tab: `page` {doc, widget (its check shows as done), kind (the AI's fresh look)}; `refuse`: the app does not take the form back. */
async function rig({reason = 'captcha_preflight', judged = false, kind = {role: 'form'}, refuse = false, judge = true, answers, sinceOurs = () => null, onTell = () => {}} = {}) {
  const logged = [];
  const stored = {}, page = {doc: 'd1', widget: false, kind}, tab = {id: 7, windowId: 3, url: URL_, status: 'complete'}, told = [], did = [];
  let stopped = false;
  globalThis.chrome = {storage: {local: {get: async key => ({[key]: stored[key]}), set: async value => { Object.assign(stored, structuredClone(value)); }}},
    tabs: {query: async () => [], get: async () => tab}, windows: {create: async () => ({id: 3, tabs: [tab]}), get: async () => ({id: 3}), update: async () => ({})},
    scripting: {executeScript: async ({args: [remember]}) => [{frameId: 0, documentId: page.doc, result: remember ? !page.widget : page.widget}]}};
  const run = createBackgroundSession({chrome: globalThis.chrome, parseMark});
  await run.start({session: 's1', url: URL_, mode: 'auto'});
  const checks = createCheckPassed({sinceOurs, note: (area, message, fields) => logged.push([message, fields]), owned: () => run, go: async () => did.push('go'), hold: async () => did.push('hold'), done: () => did.push('done'), isStopped: () => stopped, jobOf: async () => 'job',
    tell: async (_, payload) => { await onTell(); told.push(payload); return {ok: !refuse, ...(answers ? {answers} : {})}; }, write: async (session, given) => { did.push(['write', session, given]); return given; }, judge: async () => { did.push('judge'); return judge; },
    reader: () => ({askKind: async () => { did.push('look'); return page.kind; }, readAgain: async () => { did.push('read'); }})});
  await run.requireManual('s1', reason);
  await checks.held('s1', 7, judged);
  return {run, checks, page, tab, told, did, logged, stop: () => { stopped = true; }, row: () => run.inspect('s1')};
}

test('nothing changed on the page: no look, no report, still the person\'s', async () => {
  const r = await rig();
  assert.equal(await r.checks.look('s1'), '');
  assert.deepEqual([r.did, r.told, (await r.row()).manualRequired], [[], [], true]);
});

test('the check shows as done on the same page: solved, and the same tab is filled on; a form that was filled already is judged instead', async () => {
  const before = await rig();
  before.page.widget = true;
  assert.equal(await before.checks.look('s1'), 'on');
  assert.deepEqual([before.told, before.did, await before.run.mayContinue('s1')], [[{action: 'check-passed', solved: true, acted: false}], ['go', 'read'], true]);
  assert.equal(await before.run.observe('s1', 'form', true), '', 'its first look does not hand the same form over for the check just solved');
  assert.equal(await before.run.observe('s1', 'no-form', true), 'captcha_runtime', 'a new check in front of the page does');
  const after = await rig({reason: 'captcha_runtime', judged: true});
  after.page.widget = true;
  assert.equal(await after.checks.look('s1'), 'on');
  assert.deepEqual(after.did, ['go', 'judge', 'done'], 'the judged form is uncovered for the person\'s Submit');
});

test('a new page after the check goes on without a word of "solved"; a new page that still asks stays the person\'s', async () => {
  for (const reason of ['captcha_preflight']) {
    const r = await rig({reason});
    r.page.doc = 'd2';
    assert.equal(await r.checks.look('s1'), 'on');
    assert.deepEqual([r.told, r.did], [[{action: 'check-passed', solved: false, acted: false}], ['look', 'go', 'read']], 'looked at first, then lifted');
    const again = await rig({reason, kind: {role: 'no-form', botCheck: true}});
    again.page.doc = 'd2';
    assert.equal(await again.checks.look('s1'), 'still');
    assert.deepEqual([again.told, again.did, (await again.row()).manualRequired], [[{action: 'check-still', pressed: false, looks: 1, acted: false}], ['look'], true]);
    assert.equal(await again.checks.look('s1'), '', 'the same page is not asked about twice');
  }
});

test('a check page that loads itself for ever is looked at a few times, then only when the person presses Continue', async () => {
  const r = await rig({kind: {role: 'no-form', botCheck: true}});
  for (let n = 0; n < LOOKS + 3; n++) { r.page.doc = `n${n}`; await r.checks.look('s1'); }
  assert.equal(r.did.length, LOOKS);
  r.page.kind = {role: 'form'};
  assert.equal(await r.checks.look('s1', {pressed: true}), 'on');
});

test('never after a Submit press, a Stop, on a question, while the page loads, or when the app does not take the form back', async () => {
  const pressed = await rig(); await pressed.run.patch('s1', {attempt: 'a1'});
  const stopped = await rig(); stopped.stop();
  const question = await rig({reason: 'incomplete_or_uncertain'}), loading = await rig(); loading.tab.status = 'loading';
  for (const r of [pressed, stopped, question, loading]) {
    Object.assign(r.page, {doc: 'd2', widget: true});
    assert.equal(await r.checks.look('s1', {pressed: true}), '');
    assert.deepEqual([r.told, r.did, (await r.row()).manualRequired], [[], [], true]);
  }
  const refused = await rig({refuse: true}); refused.page.widget = true;
  assert.equal(await refused.checks.look('s1'), '');
  assert.deepEqual([refused.did, (await refused.row()).manualRequired], [[], true]);
});

test('a filled form nobody could judge after the check is the person\'s again', async () => {
  const r = await rig({reason: 'captcha_runtime', judged: true, judge: false});
  r.page.widget = true;
  assert.equal(await r.checks.look('s1'), '');
  assert.deepEqual([(await r.row()).manualReason, r.did.at(-1), r.told.at(-1)], ['judgment_unavailable', 'hold', {action: 'manual', reason: 'judgment_unavailable'}]);
});

test('in the page: only the very checks that were open at the hand-over count as done', t => {
  const box = {}, fields = [{el: box, check: true, filled: false}];
  globalThis.__jobadabraPanelForm = {fields: () => fields, isSyntheticCaptcha: field => field.check};
  t.after(() => { delete globalThis.__jobadabraPanelForm; delete globalThis.__jobadabraHeldCheck; });
  assert.deepEqual([widgetIn(true), widgetIn(false)], [true, false]);
  fields[0].filled = true;
  assert.equal(widgetIn(false), true);
  fields[0] = {el: {}, check: true, filled: true};
  assert.equal(widgetIn(false), false, 'a check drawn anew says nothing');
  assert.deepEqual([widgetIn(true), widgetIn(false)], [false, false], 'one that was done already is no new solving');
});

test('the pass of a solved check ends with its page: a later check, open on it or on another document, is handed over', async () => {
  for (const later of [{widget: false}, {doc: 'd2'}]) {
    const r = await rig();
    r.page.widget = true;
    assert.equal(await r.checks.look('s1'), 'on');
    await r.checks.expire('s1', 7);
    assert.equal(await r.run.observe('s1', 'form', true), '', 'the same solved check stays passed');
    Object.assign(r.page, later);
    await r.checks.expire('s1', 7);
    assert.equal(await r.run.observe('s1', 'form', true), 'captcha_runtime', JSON.stringify(later));
  }
});

test('an AI that did not answer is asked again on the next poll, a few times at most', async () => {
  const r = await rig({kind: null});
  r.page.doc = 'd2';
  for (let poll = 0; poll < 6; poll++) assert.equal(await r.checks.look('s1'), '');
  assert.deepEqual([r.did.length, r.told], [4, []]);
  r.page.kind = {role: 'form'};
  assert.equal(await r.checks.look('s1', {pressed: true}), 'on');
});


// Met live on 0.9.98 (22 Dec 2026, session ec749aec): the site loaded its check page again every ~2 min 20 s. Each load counted as "asked again" and used up the looks, though nobody had touched it.
const wall = {role: 'no-form', botCheck: true};
const reload = async (r, names) => { for (const doc of names) { r.page.doc = doc; await r.checks.look('s1'); } };

test('the site\'s own reloads never count as asking again, and the person who then opens the view and solves it is noticed', async () => {
  const r = await rig({kind: wall});
  await reload(r, ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']);
  assert.deepEqual(r.told.map(t => [t.action, t.acted]), Array(LOOKS).fill(['check-still', false]), 'four looks, none counted');
  await r.checks.tried('s1', {acted: false});   // the live view opens
  r.page.widget = true;   // the person solves it on the page now shown
  assert.equal(await r.checks.look('s1'), 'on');
  assert.deepEqual(r.told.at(-1), {action: 'check-passed', solved: true, acted: false});
});

test('a new page after the person acted on an earlier one counts; a click on the page being looked at does not count that page', async () => {
  const r = await rig({kind: wall});
  await reload(r, ['r1', 'r2', 'r3', 'r4', 'r5']);
  await r.checks.tried('s1', {acted: true});   // a click on r5, which the spent budget never looked at
  await reload(r, ['r5']);
  assert.equal(r.told.length, LOOKS, 'its open check is remembered without a look: the page being acted on is never counted');
  await reload(r, ['r6', 'r7']);
  assert.deepEqual(r.told.slice(LOOKS).map(t => t.acted), [true, false], 'r6 counted once, r7 nobody');
});

test('each new page at a check says how long before it a navigation of ours was, or that there was none', async () => {
  let ago = null;
  const r = await rig({kind: wall, sinceOurs: () => ago});
  await reload(r, ['r1']); ago = 1200; await reload(r, ['r2', 'r2']);
  assert.deepEqual(r.logged.filter(([message]) => message === 'check: a new page').map(([, fields]) => fields.ourMoveMsAgo), [null, 1200]);
});

test('our own moves are remembered per tab for an hour, then dropped', () => {
  const at = 1_000_000;   // clock: relative the times are all passed in
  noteMove(1, at);
  assert.deepEqual([msSinceOurMove(1, at + 500), msSinceOurMove(2, at)], [500, null]);
  noteMove(2, at + 2 * 60 * 60 * 1000);
  assert.equal(msSinceOurMove(1, at + 500), null, 'the old entry is gone once another tab is noted');
});

test('no start is made over a row whose pass is being taken; a refused one says why', async () => {
  let during = 'unset', checks = null;
  const command = {session: 's1', url: URL_, mode: 'fill', resumed: true};
  const r = await rig({onTell: async () => { during = await checks.start(command); }});
  checks = r.checks;
  assert.equal((await checks.start(command)).ok, false, 'held at its check: a resumed start is refused');
  assert.deepEqual(r.logged.at(-1), ['a start was refused', {session: 's1', reason: 'captcha_preflight', resumed: true}]);
  r.page.widget = true;
  assert.equal(await checks.look('s1'), 'on');
  assert.deepEqual([during, (await checks.start(command)).ok], [null, true]);
});

test('A216: an answer given while the check stood is written once the page is let go, before the form is judged; never on a refused pass or a page that still asks', async () => {
  const answers = [{label: 'Location', value: 'Geneva'}];
  const r = await rig({reason: 'captcha_runtime', judged: true, answers});
  assert.deepEqual(r.did, [], 'nothing while the check stands');
  r.page.widget = true;
  assert.equal(await r.checks.look('s1'), 'on');
  assert.deepEqual(r.did, ['go', ['write', 's1', answers], 'judge', 'done']);
  assert.deepEqual(r.told.at(-1), {action: 'check-answered', placed: answers}, 'only now the app lets go of them');
  const refused = await rig({reason: 'captcha_runtime', judged: true, answers, refuse: true});
  refused.page.widget = true;
  await refused.checks.look('s1');
  const still = await rig({answers, kind: {role: 'no-form', botCheck: true}});
  still.page.doc = 'd2';
  await still.checks.look('s1');
  assert.deepEqual([refused.did, still.did], [[], ['look']]);
});
