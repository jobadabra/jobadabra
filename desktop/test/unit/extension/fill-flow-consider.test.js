// Characterizes consider's ordered page reads, decisions, exits and fill effects without a browser or live app.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {registerHooks} from 'node:module';
import {test} from 'node:test';
import {catalogs} from '../../../../extension/i18n.js';

const tab = {id: 7, url: 'https://jobs.example.test/apply#jobpilotto-fill=s1'};
const job = 'https://jobs.example.test/job/1#kit';
const shape = {fields: 2, textareas: 0, files: 0, passwords: 0, choices: 0, nodes: 10};
const form = {role: 'form', kind: 'form', by: 'ai', confidence: 0.9};
let serial = 0;

// Run the actual flow modules with Chrome and their external collaborators replaced by recorded fakes.
async function rig(t, options = {}) {
  const calls = [], started = new Set(options.started ? ['7 https://jobs.example.test/apply'] : []);
  const record = (name, value) => (...args) => { calls.push([name, ...args]); return value; };
  const asyncRecord = (name, value) => async (...args) => { calls.push([name, ...args]); return value; };
  const counts = [...(options.counts || [shape])], tabReads = [...(options.tabs || [tab])], answers = [...(options.answers || [form])];
  const result = options.result || {filled: 2, todo: [], trace: []};
  const reads = {now: 0};
  const deps = {
    counted: fn => async (...args) => { reads.now++; try { return await fn(...args); } finally { reads.now--; } },
    displayText:(key,values)=>globalThis.__jobadabraFormatDisplayMessage(catalogs.en,catalogs.en,'en',key,values),
    isStopped: (...args) => { calls.push(['stopped', ...args]); return !!options.stopped || !!options.stopDuringWatch && named(calls, 'stopped').length > 1; }, backgroundMayFill: asyncRecord('mayFill', options.mayFill !== false),
    backgroundPage: asyncRecord('backgroundPage', !!options.backgroundPage), backgroundLook: asyncRecord('look', !!options.looked), restoreLostQuery: asyncRecord('restore', !!options.restored),
    pageKey: url => String(url).split('#')[0], openRead: record('openRead', options.moved ? 0 : 1), dropIfLate: (...args) => { calls.push(['late', ...args]); return options.late === true || named(calls, 'late').length === options.lateAt; },
    pageStill: asyncRecord('still', {}), closeConsentEverywhere: asyncRecord('close', options.banner || ''), expandSections: asyncRecord('expand'),
    pageShape: async (...args) => { calls.push(['shape', ...args]); return counts.length > 1 ? counts.shift() : counts[0]; },
    settings: asyncRecord('settings', {}), askEarly: asyncRecord('early'),
    labelReaderIn: asyncRecord('labels'), pageSketchOf: asyncRecord('sketch', {controls: [], buttons: []}),
    framesOf: asyncRecord('frames', []), noteFrames: record('noteFrames'), frameSketch: record('frameSketch', []), mailsOf: asyncRecord('mails', []),
    apiFor: async (...args) => { calls.push(['api', ...args]); if (args[2] === '/extension/site-password') return {mode: options.confirm ? 'confirm' : 'fill'}; return answers.length > 1 ? answers.shift() : answers[0]; },
    noEffectOf: () => [], noteSignal: record('signal'), accountOutcome: asyncRecord('outcome'),
    climbOnUnsure: asyncRecord('unsure', options.unsure || null), readWhileDrawing: async (answer, parts) => { calls.push(['drawing', answer]); return options.drawing ? parts.again() : answer; },
    pageRole: record('rule', options.ruled || 'form'), controlsOf: () => [],
    markPage: asyncRecord('mark'), takePressed: record('takePressed', null), noteRole: asyncRecord('role'), accountStep: asyncRecord('account'),
    identityOf: asyncRecord('identity', {session: 's1', job, url: tab.url}), bindSession: asyncRecord('bind'),
    formCame: (before, after) => after.fields > before.fields,
    applyPhrases: asyncRecord('phrases', []), applyPressed: new Map(),
    pressApply: asyncRecord('press', options.attempt || {pressed: '', buttons: ['Apply']}), notePressed: record('notePressed'),
    startRoute: async (key, parts) => { calls.push(['route', key]); const look = await parts.ask(); if (!options.route) return {}; return {route: 'manual', pressed: (await parts.press([{key: 'apply_button', phrase: look.applyButton}])).pressed}; },
    laterLookIsForm: (first, later) => first?.role !== 'form' && later?.role === 'form', noteNoEffect: record('noEffect'), clickTrace: asyncRecord('clickTrace', {}),
    confirmedBody: record('confirmed', null), verifiedBody: record('verified', null),
    brokenOf: counts => counts?.status === 503 ? 'unavailable' : null, onBrokenPage: asyncRecord('broken'),
    noJobPage: kind => kind?.kind === 'other',
    takeFrame: record('takeFrame', options.left || ''), frameShowsForm: async (...args) => { calls.push(['frameShows', ...args]); options.duringFrame?.(options); return options.frameShows === true; }, keepFrame: record('keepFrame'), dropFrame: () => {},
    frameSrcOf: record('frameSrc', options.frame || ''), claimFrame: record('claim', true), moveTab: asyncRecord('move'),
    climbOnStall: asyncRecord('stall', options.stall || null),
    emailReport: () => options.email || null, toldReport: () => options.told || null, closedReport: () => options.closed || null, otherReport: () => options.other || null,
    blindOn: () => false, blindOr: (_, signal) => signal,
    closerLook: asyncRecord('closer', options.closer || 'none'), lastLook: new Map([[7, {control: 'Upload'}]]),
    restartFromPosting: asyncRecord('restart', !!options.restart), deadEnd: record('deadEnd'),
    notePage: record('page'), noteProgress: record('progress'), forgetGivenUp: record('forget'),
    handGivenUpToPerson: asyncRecord('hand'), formNext: asyncRecord('next'), setApply: record('applyState'),
    ownSpan: (_tabId, _name, run) => run(), decide: asyncRecord('decide'), STILL_MS: {maxMs: 5000},
    afterOwnSubmit: async () => options.afterSubmit || '',   // submit-watch.js: not recorded, so the orders below stay those of a tab with no Submit
  };
  const root = new URL('../../../../extension/', import.meta.url);
  const source = fs.readdirSync(root).filter(file => /^fill-flow.*\.js$/.test(file)).map(file => fs.readFileSync(new URL(file, root), 'utf8')).join('\n');
  const names = [...source.matchAll(/import \{([^}]+)\} from/g)].flatMap(match => match[1].split(',').map(name => name.trim()));
  // Unknown collaborators fail closed; initialization-only hooks and unused branches are inert.
  for (const name of names) if (!(name in deps)) deps[name] = () => {};
  const key = `__considerTest${serial++}`;
  globalThis[key] = deps;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const resolved = next(specifier, context);
      if (resolved.url.includes('/extension/') && !resolved.url.includes('?')) return {...resolved, url: `${resolved.url}?${key}`};
      return resolved;
    },
    load(url, context, next) {
      if (url.includes('/extension/') && !/\/fill-flow[^/]*\.js\?/.test(url)) {
        return {format: 'module', shortCircuit: true, source: [...new Set(names)].map(name => `export const ${name} = globalThis.${key}.${name};`).join('\n')};
      }
      return next(url, context);
    },
  });
  t.after(() => { hooks.deregister(); delete globalThis[key]; });
  t.mock.method(globalThis, 'fetch', () => { throw new Error('no network in consider characterization'); });
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { if (ms === 2000 && options.watchWait) options.watchWait.then(callback); else if (ms < 40000) queueMicrotask(callback); return 0; });
  let now = 10000;
  t.mock.method(Date, 'now', () => (now += options.clockTick || 0));
  t.mock.method(globalThis.crypto, 'randomUUID', () => 'fill-token');
  const oldChrome = globalThis.chrome;
  t.after(() => { if (oldChrome === undefined) delete globalThis.chrome; else globalThis.chrome = oldChrome; });
  globalThis.chrome = {
    runtime: {onMessage: {addListener() {}}},
    tabs: {get: async (...args) => { calls.push(['tab', ...args]); return options.moved ? {...tab, url: 'https://jobs.example.test/next'} : tabReads.length > 1 ? tabReads.shift() : tabReads[0]; }},
    scripting: {executeScript: async spec => { calls.push(['script', spec.args || null]); if (options.endWriteRejected && spec.args?.[2] !== 'running') throw new Error('frame gone'); return [{result: true}]; }},
  };
  const flow = await import(`../../../../extension/fill-flow.js?${key}`);
  flow.initFillFlow({started, fillOpenedTab: asyncRecord('fill', result), reportFlow: asyncRecord('report'), progress: asyncRecord('say')});
  calls.length = 0;
  return {calls, started, reads, run: () => flow.consider(tab, job)};
}

// Only collaborator call names are projected here; argument assertions below pin the public effects.
const order = calls => calls.map(call => call[0]);
const lines = calls => calls.filter(call => call[0] === 'decide').map(call => call[2]);
const sayings = calls => calls.filter(call => call[0] === 'say');
const named = (calls, name) => calls.filter(call => call[0] === name);
const prefix = ['stopped', 'mayFill', 'page', 'restore', 'still', 'tab', 'openRead', 'look', 'close', 'expand', 'shape'];

for (const [name, options, expected] of [
  ['stopped', {stopped: true}, ['stopped']],
  ['background may not fill', {mayFill: false}, ['stopped', 'mayFill']],
  ['already started', {started: true}, ['stopped', 'mayFill']],
  ['restored query', {restored: true}, ['stopped', 'mayFill', 'page', 'restore']],
  ['tab moved on', {moved: true}, ['stopped', 'mayFill', 'page', 'restore', 'still', 'tab', 'openRead']],
  ['a triage read is looked at lightly and ends before the page is prepared or any Apply is pressed (#3519)', {looked: true}, ['stopped', 'mayFill', 'page', 'restore', 'still', 'tab', 'openRead', 'look']],
]) test(`consider exits: ${name}`, async t => {
  const r = await rig(t, options);
  assert.equal(await r.run(), undefined);
  assert.deepEqual(order(r.calls), expected);
  assert.deepEqual(lines(r.calls), []);
  assert.deepEqual(sayings(r.calls), []);
});

// Owner, 10 Dec 2026 (Proton on Greenhouse): the redirect to /confirmation after the person's Submit kept the mark, and a new fill read it ("Reading this page…"), then went back to the posting.
for (const [state, line, say] of [
  ['judging', "the page after this tab's Submit: the app judges it first, no fill", []],
  ['confirmed', "the page after this tab's confirmed Submit: no new fill", [['say', 7, '', '', 'done']]],
]) test(`consider exits on the page after this tab's own Submit (${state}): nothing is read, pressed or filled`, async t => {
  const r = await rig(t, {afterSubmit: state});
  assert.equal(await r.run(), undefined);
  assert.deepEqual(order(r.calls).filter(name => name !== 'decide' && name !== 'say'), ['stopped', 'mayFill']);
  assert.deepEqual(lines(r.calls), [line]);
  assert.deepEqual(sayings(r.calls), say, 'a confirmed Submit ends the Apply: the dim lifts, no "Reading this page…"');
  assert.equal(r.started.size, 0, 'the page is not marked as read: the watch may still hand it back to a fill');
});

test('popup closes and settles before sections expand and the page is read', async t => {
  const r = await rig(t, {banner: 'No thanks'});
  await r.run();
  assert.deepEqual(order(r.calls).slice(0, 14), [...prefix.slice(0, 9), 'decide', 'say', 'still', 'expand', 'shape']);
  assert.deepEqual(named(r.calls, 'close'), [['close', 7, {cookiesOnly: true}]]);
  assert.deepEqual(sayings(r.calls), [['say', 7, 'Closed a popup ("No thanks")'], ['say', 7, 'Reading this page…']]);
  assert.deepEqual(lines(r.calls), ['closed a popup', 'page kind: form', 'filling']);
});

test('form filled: ordered asks, marks, token writes, fill, report and next-step handoff', async t => {
  const r = await rig(t);
  assert.equal(await r.run(), undefined);
  assert.deepEqual(order(r.calls), [...prefix, 'settings', 'early', 'say', 'mark', 'labels', 'outcome', 'sketch', 'frames', 'noteFrames', 'frameSketch', 'mails', 'script', 'settings', 'api', 'signal', 'late', 'drawing', 'late', 'backgroundPage', 'late', 'rule', 'late', 'decide', 'mark', 'takePressed', 'role', 'mark', 'backgroundPage', 'forget', 'decide', 'late', 'script', 'fill', 'tab', 'script', 'applyState', 'report', 'confirmed', 'hand', 'next']);
  assert.deepEqual(named(r.calls, 'fill'), [['fill', tab, 'https://jobs.example.test/job/1', false, {fast: true, quiet: true, endsRun: false}]]);
  assert.deepEqual(named(r.calls, 'script').slice(1), [['script', [JSON.stringify({state: 'running'}), 'fill-token', 'running']], ['script', [JSON.stringify({state: 'done', filled: 2, left: 0, todo: []}), 'fill-token', 'done']]]);
  assert.deepEqual(lines(r.calls), ['page kind: form', 'filling']);
  assert.deepEqual(sayings(r.calls), [['say', 7, 'Reading this page…']]);
  assert.deepEqual(named(r.calls, 'report'), [['report', tab, {role: 'form', ok: true}]]);
  await r.run();
  assert.deepEqual(order(r.calls).slice(-2), ['stopped', 'mayFill'], 'a completed page keeps its started key');
});

// #2800: the fill pass inside fillPage no longer says `done` (the fake fillOpenedTab here stands for it, asked with endsRun: false); the fill's end on its page is the one verdict.
test('fillPage: one Apply verdict per fill, after the end is written on the page (#2800)', async t => {
  const r = await rig(t);
  await r.run();
  const seq = order(r.calls).filter(name => name === 'applyState' || name === 'script' || name === 'say');
  assert.equal(named(r.calls, 'applyState').length, 1, 'one verdict per fill');
  assert.deepEqual(named(r.calls, 'applyState'), [['applyState', 7, 'done']]);
  assert.ok(seq.lastIndexOf('script') < seq.indexOf('applyState'), 'done comes after the fill\'s end is written on its page');
  assert.equal(named(r.calls, 'fill')[0][4].endsRun, false, 'the pass inside fillPage does not end the run itself');
});

test('fillPage: an end write the page rejects still ends the run with done (#2800)', async t => {
  const r = await rig(t, {endWriteRejected: true});
  await r.run();
  assert.deepEqual(named(r.calls, 'applyState'), [['applyState', 7, 'done']]);
});

test('fillPage: a tab that moved on during the fill gets no verdict from this read: the next page\'s read owns the end (#2800 try 2)', async t => {
  const r = await rig(t, {tabs: [tab, {...tab, url: 'https://jobs.example.test/next'}]});
  await r.run();
  assert.deepEqual(named(r.calls, 'applyState'), [], 'no page write, so no verdict from writeState');
  assert.deepEqual(sayings(r.calls).filter(call => call.length > 3), [], 'local trace, 2 of 8 runs: this stale read\'s `done` came 4 ms before the form\'s first step turned it back on (the dim flashed off)');
  assert.ok(lines(r.calls).includes('the tab moved on during the fill: its end state is left to the next page'));
});

// #2800 try 2: a read that is no longer the tab's current one (the posting's, while the tab went on to the form) says no verdict to the tab.
test('watchPage: a stale read says no your-turn to a tab a newer read owns (#2800 try 2)', async t => {
  const kind = {role: 'no-form', kind: 'posting', by: 'ai'}, PAGE_STATE_GUARD = 6;   // the read's 6th late() is the verdict guard of watchPage (the 7th, before its state write, is pinned by read-generation.test.js); the positive control below fails loudly if a late() is added before it
  const r = await rig(t, {answers: [kind], counts: [{...shape, fields: 1}], ruled: 'no-form', lateAt: PAGE_STATE_GUARD});
  await r.run();
  assert.equal(named(r.calls, 'late').length, PAGE_STATE_GUARD, 'positive control: the read reached its page-state guard and was late there');
  assert.deepEqual(named(r.calls, 'deadEnd'), [], 'positive control: a stale read reports nothing');
  assert.deepEqual(sayings(r.calls).filter(call => call.length > 3), [], 'no verdict from a stale read');
  assert.deepEqual(named(r.calls, 'applyState'), []);
});

// 21 Dec 2026: a closed posting led to the employer's job list, filled for its search boxes; the fill's report must know that is all that made it a form (trace-settle.js withoutCvOnOtherPages).
for (const [name, answer, kept] of [['a posting taken as the form for its fields is remembered as such', {role: 'no-form', kind: 'posting', by: 'ai'}, ['form', {byFields: true}]],
  ['a page judged the form is remembered as just that', {role: 'form', kind: 'form', by: 'ai'}, ['form']]]) test(name, async t => {
  const r = await rig(t, {answers: [answer], counts: [shape], ruled: 'form'});
  await r.run();
  assert.deepEqual(named(r.calls, 'role').at(-1).slice(3), kept);
});

test('no form: press refused, digest asked, state and dead end reported', async t => {
  const kind = {role: 'no-form', kind: 'posting', by: 'ai'};
  const r = await rig(t, {answers: [kind], counts: [{...shape, fields: 1}], ruled: 'no-form'});
  await r.run();
  assert.deepEqual(order(r.calls).slice(0, 11), prefix);
  assert.deepEqual(lines(r.calls), ['page kind: posting', 'no Apply button to press', 'no form on this page']);
  assert.deepEqual(named(r.calls, 'press'), [['press', 7, [], '', '', []]]);
  assert.deepEqual(named(r.calls, 'stall'), [['stall', tab, assertFunction(r.calls, 'stall'), '7 https://jobs.example.test/apply', kind]]);
  assert.deepEqual(order(r.calls).slice(-12), ['backgroundPage', 'late', 'tab', 'say', 'mark', 'late', 'script', 'applyState', 'decide', 'takeFrame', 'deadEnd', 'report']);
  assert.deepEqual(named(r.calls, 'deadEnd')[0][1], {job: 'https://jobs.example.test/job/1', host: 'jobs.example.test', why: 'no-form', tabId: 7, page: tab.url, needs: ''});
  assert.deepEqual(sayings(r.calls), [['say', 7, 'Reading this page…'], ['say', 7, '', '', '']], 'the step is cleared; the verdict is the page-state write\'s');
  assert.deepEqual(named(r.calls, 'applyState'), [['applyState', 7, 'done']], '#2800 try 2: ONE verdict per read (it said your-turn, then done a few ms later)');
});

// Why (13 Dec 2026, live: a job board's "Continue without an account" opens a "make sure you're human" step): the look that can name a check was not asked again after the second press, so the run ended as "no form".
test('a start route that brings no form: the page is looked at once more, and a check in front of it is the reason', async t => {
  const posting = {role: 'no-form', kind: 'posting', by: 'ai', applyButton: 'Apply'}, check = {...posting, kind: 'other', applyButton: '', botCheck: true};
  const start = {...posting, applyButton: 'Continue without an account', applyRoute: 'manual'};
  const ends = async (t2, answers, route = true) => {
    const r = await rig(t2, {answers, counts: [{...shape, fields: 0}], attempt: {pressed: 'Apply', buttons: []}, route, clockTick: 500});
    await r.run();
    const order = r.calls.filter(call => call[0] === 'press' || call[3] === '/extension/page-kind').map(call => (call[0] === 'press' ? `press ${call[3] || 'Apply'}` : 'look'));
    return {order: order.join(', '), seen: named(r.calls, 'backgroundPage').at(-1).slice(2), dead: named(r.calls, 'deadEnd').length, stalls: named(r.calls, 'stall').length};
  };
  const ROUTE = 'look, press Apply, look, press Continue without an account, look';
  await t.test('a check', async t2 => assert.deepEqual(await ends(t2, [posting, start, check]), {order: ROUTE, seen: ['no-form', true], dead: 1, stalls: 0}));
  await t.test('no check: as before, one look more', async t2 => assert.deepEqual(await ends(t2, [posting, start, posting]), {order: ROUTE, seen: ['no-form', false], dead: 1, stalls: 1}));
  await t.test('no answer in time: as before', async t2 => assert.deepEqual(await ends(t2, [posting, start, null]), {order: ROUTE, seen: ['no-form', false], dead: 1, stalls: 1}));
  await t.test('no route pressed: not one look more', async t2 => assert.deepEqual(await ends(t2, [posting, start, check], false), {order: 'look, press Apply, look', seen: ['no-form', false], dead: 1, stalls: 1}));
});

// #2800 try 2 (CI run 41276590786: working -> your-turn -> done 67 ms later, 731 ms into the form's document): the posting's read, still the tab's current read because the form's read had not begun,
// found the tab showing another page and said its verdict to it.
test('watchPage: a read says no verdict to a tab that already shows another page (#2800 try 2)', async t => {
  const kind = {role: 'no-form', kind: 'posting', by: 'ai'};
  const r = await rig(t, {answers: [kind], counts: [{...shape, fields: 1}], ruled: 'no-form', tabs: [tab, {...tab, url: 'https://jobs.example.test/form'}]});
  await r.run();
  assert.ok(order(r.calls).includes('backgroundPage'), 'positive control: the read got as far as watchPage');
  assert.deepEqual(sayings(r.calls), [['say', 7, 'Reading this page…']], 'no clear, no verdict');
  assert.deepEqual(named(r.calls, 'applyState'), []);
  assert.deepEqual(named(r.calls, 'script').filter(call => call[1]), [], 'nothing is written on the form the tab shows now');
  assert.deepEqual(named(r.calls, 'deadEnd'), [], 'nothing is reported for the page the tab left');
});

// The real askKind callback is passed unchanged to the ladder.
function assertFunction(calls, name) { const fn = named(calls, name)[0][2]; assert.equal(typeof fn, 'function'); return fn; }

test('nothing filled climbs the text and picture ladder before incomplete and after-fill', async t => {
  const result = {filled: 0, unfilledRequired: 1, trace: [{required: true, outcome: 'left', label: ' CV  upload '}]};
  const r = await rig(t, {result, closer: 'blocked'});
  await r.run();
  assert.deepEqual(named(r.calls, 'closer'), [false, true].map(picture => ['closer', tab, 0, 'the fill put nothing in and required fields are left', {kind: 'form', picture}]));
  assert.deepEqual(order(r.calls).slice(-6), ['closer', 'closer', 'decide', 'deadEnd', 'hand', 'next']);
  assert.deepEqual(lines(r.calls), ['page kind: form', 'filling', 'nothing filled, required fields left: the person is told, Claude is offered']);
  assert.equal(named(r.calls, 'deadEnd')[0][1].needs, 'CV upload · try "Upload"');
  assert.equal(named(r.calls, 'deadEnd')[0][1].why, 'incomplete');
});

test('read refused then retried before any AI asks', async t => {
  const r = await rig(t, {counts: [null, null, shape]});
  await r.run();
  assert.deepEqual(order(r.calls).slice(0, 14), [...prefix, 'shape', 'shape', 'settings']);
  assert.deepEqual(lines(r.calls), ['page kind: form', 'filling']);
  assert.deepEqual(named(r.calls, 'fill').length, 1);
});

for (const [name, options, stop] of [
  ['read never succeeds', {counts: [null]}, 'broken'],
  ['broken page', {counts: [{...shape, status: 503}]}, 'broken'],
  ['late answer', {late: true}, 'decide'],
  ['background page hands over', {backgroundPage: true}, 'backgroundPage'],
]) test(`consider exits: ${name}`, async t => {
  const r = await rig(t, options);
  await r.run();
  assert.equal(order(r.calls).at(-1), stop);
  assert.equal(named(r.calls, 'fill').length, 0);
  if (stop === 'broken') assert.deepEqual(r.started.size, options.counts[0] ? 1 : 0);
});

for (const confirm of [false, true]) test(`account page: ${confirm ? 'confirmation waits without refilling' : 'details fill before account step'}`, async t => {
  const r = await rig(t, {answers: [{role: 'account', kind: 'account', by: 'ai', accountStep: 'sign_in'}], ruled: 'account', counts: [{...shape, passwords: 1}], confirm});
  await r.run();
  assert.equal(named(r.calls, 'fill').length, confirm ? 0 : 1);
  assert.equal(named(r.calls, 'account').length, 1);
  assert.equal(named(r.calls, 'next').length, 0);
  assert.deepEqual(lines(r.calls), confirm ? ['page kind: account', 'account page left for Claude'] : ['account page (sign_in): filled with your details', 'page kind: account', 'filling']);
  if (!confirm) assert.ok(order(r.calls).indexOf('fill') < order(r.calls).indexOf('account'));
});

for (const [name, options, expected] of [
  ['Apply navigates', {tabs: [tab, {...tab, url: 'https://jobs.example.test/form'}]}, ['page kind: posting', 'pressed the Apply button', 'after the press: the page moved']],
  ['Apply brings a form', {counts: [{...shape, fields: 1}, shape]}, ['page kind: posting', 'pressed the Apply button', 'after the press: a form came', 'filling']],
  ['Apply has no effect and fresh look says form', {clockTick: 1000, answers: [{role: 'no-form', kind: 'posting'}, form]}, ['page kind: posting', 'pressed the Apply button', 'after the press: no form came', 'page sketched for a second look', 'a later look says this page is the form: filled', 'page kind corrected: a later look says form', 'filling']],
]) test(`posting: ${name}`, async t => {
  const r = await rig(t, {answers: [{role: 'no-form', kind: 'posting'}], counts: [{...shape, fields: 1}], ruled: 'no-form', attempt: {pressed: 'Apply', buttons: ['Apply']}, ...options});
  await r.run();
  assert.deepEqual(lines(r.calls), expected);
  assert.equal(named(r.calls, 'fill').length, name === 'Apply navigates' ? 0 : 1);
});

test('a named application frame opens before the stall ladder and releases the started key', async t => {
  const kind = {role: 'no-form', kind: 'posting', form_frame: 0};
  const r = await rig(t, {answers: [kind], counts: [{...shape, fields: 1}], ruled: 'no-form', frame: 'https://forms.example.test/apply'});
  await r.run();
  assert.deepEqual(order(r.calls).slice(-4), ['frameSrc', 'claim', 'decide', 'move']);
  assert.deepEqual(named(r.calls, 'move'), [['move', 7, 'https://forms.example.test/apply']]);
  assert.equal(r.started.size, 0);
});

// Why (20 Dec 2026, A26; the owner's log of 18 Dec): the AI named the form's frame, Apply was pressed first and led to the employer's job list, 16 of 16 times; then "no form".
const FRAME = 'https://forms.example.test/apply', apply = {pressed: 'Apply Now', buttons: ['Apply Now']}, framed = {role: 'no-form', kind: 'posting', form_frame: 0};
const posting = {counts: [{...shape, fields: 1}], ruled: 'no-form', attempt: apply};
test('a posting whose named frame shows a form: the frame is opened and Apply is not pressed', async t => {
  const r = await rig(t, {...posting, answers: [framed], frame: FRAME, frameShows: true});
  await r.run();
  assert.deepEqual([named(r.calls, 'press').length, named(r.calls, 'move')], [0, [['move', 7, FRAME]]]);
  assert.equal(r.started.size, 0);
});

test('a named frame without a form: Apply is pressed and the frame is kept for the page it leads to', async t => {
  const r = await rig(t, {...posting, answers: [framed], frame: FRAME, tabs: [tab, {...tab, url: 'https://jobs.example.test/'}]});
  await r.run();
  assert.deepEqual([named(r.calls, 'press').length, named(r.calls, 'keepFrame').map(call => call.slice(1, 3)), named(r.calls, 'move')], [1, [[7, FRAME]], []]);
});

for (const [why, change] of [['the person presses Stop', options => { options.stopped = true; }], ['a newer read takes the tab', options => { options.late = true; }]]) for (const frameShows of [true, false])
  test(`while the frame is waited for, ${why}: nothing is opened or pressed (the frame ${frameShows ? 'shows a form' : 'shows none'})`, async t => {
    const r = await rig(t, {...posting, answers: [framed], frame: FRAME, frameShows, duringFrame: change});
    await r.run();
    assert.equal(named(r.calls, 'frameShows').length, 1, 'positive control: the wait was reached');
    assert.deepEqual([named(r.calls, 'press').length, named(r.calls, 'move').length, named(r.calls, 'deadEnd').length], [0, 0, 0]);
  });

test('Apply led to a job list: the posting\'s frame is opened, and no Apply of another job is pressed there', async t => {
  const r = await rig(t, {...posting, answers: [{role: 'no-form', kind: 'other'}], left: FRAME});
  await r.run();
  assert.deepEqual([named(r.calls, 'press').length, named(r.calls, 'move'), named(r.calls, 'deadEnd').length], [0, [['move', 7, FRAME]], 0]);
});

// Why (24 Dec 2026, coordinator's question, a made-up list in a real browser): with no frame to go back to, the first Apply on the list was pressed and another job's form was filled for this one.
for (const by of ['ai', 'remembered']) test(`Apply led to a page the AI calls no job page (${by}): no Apply is pressed there, and the stronger look is asked before the person is told`, async t => {
  const r = await rig(t, {...posting, clockTick: 1000, answers: [{role: 'no-form', kind: 'other', by}]});   // the clock runs: a press would wait for its form
  await r.run();
  assert.deepEqual(['press', 'fill', 'stall', 'deadEnd'].map(name => named(r.calls, name).length), [0, 0, 1, 1]);
  assert.ok(order(r.calls).indexOf('stall') < order(r.calls).indexOf('deadEnd'));
  assert.ok(lines(r.calls).includes('the AI says this is no job page: no Apply is pressed here'));
});

test('Apply led to another step that brought no form: its own way on is tried first, then the posting\'s frame, before "no form"', async t => {
  const r = await rig(t, {...posting, answers: [{role: 'no-form', kind: 'posting'}], attempt: {pressed: '', buttons: []}, left: FRAME});
  await r.run();
  const names = order(r.calls);
  assert.deepEqual([named(r.calls, 'press').length, named(r.calls, 'move'), named(r.calls, 'deadEnd').length], [1, [['move', 7, FRAME]], 0]);
  assert.ok(names.indexOf('press') < names.indexOf('move'));
});

test('a bot check after Apply is the person\'s: the posting\'s frame is not opened over it', async t => {
  const r = await rig(t, {...posting, answers: [{role: 'no-form', kind: 'other', botCheck: true}], attempt: {pressed: '', buttons: []}, left: FRAME});
  await r.run();
  assert.equal(named(r.calls, 'move').length, 0);
});

test('a form frame that exists only after the press is opened from the look after it', async t => {
  const r = await rig(t, {...posting, clockTick: 1000, answers: [{role: 'no-form', kind: 'posting'}, framed], frame: FRAME});
  await r.run();
  assert.deepEqual([named(r.calls, 'press').length, named(r.calls, 'move')], [1, [['move', 7, FRAME]]]);
});

for (const lateAt of [2, 3, 4, 5]) test(`late answer exits at guard ${lateAt}`, async t => {
  const r = await rig(t, {lateAt});
  await r.run();
  assert.equal(named(r.calls, 'fill').length, 0);
  assert.equal(lines(r.calls).at(-1), 'late answer dropped: a newer read of this tab answered');
  assert.equal(named(r.calls, 'late').length, lateAt);
});


test('a form appearing during the empty-page watch fills before restart or dead end', async t => {
  const empty = {...shape, fields: 0};
  const r = await rig(t, {answers: [{role: 'no-form', kind: 'posting', by: 'ai'}, form],
    counts: [empty, empty, shape, shape], ruled: 'no-form', other: {why: 'other', needs: ''}, restart: true});
  await r.run();
  assert.equal(named(r.calls, 'fill').length, 1, 'new controls must reach the normal fill');
  assert.equal(named(r.calls, 'restart').length, 0, 'an active watch must own the page before fallback navigation');
  assert.equal(named(r.calls, 'deadEnd').length, 0, 'a superseded empty read must not report the filled form as a dead end');
  assert.deepEqual(states(r.calls), ['working', 'done'], '#3871: one verdict, after the fill; a "done" while the page is watched lifts the dim, which then comes back for the form');
});

// #3871: the verdict of an empty page waits for its watch, and only that one does.
const states = calls => named(calls, 'applyState').map(call => call[2]);
for (const [name, options, before, after] of [
  ['a page with no form says it once, when the watch ends', {}, [], ['done']],
  ['a page that restarts from the posting after the watch says none: the run goes on', {other: {why: 'other', needs: ''}, restart: true}, [], []],
  ['a page that asks for an email says it at once', {email: {why: 'email', needs: 'jobs@example.test'}}, ['done'], ['done']],
]) test(`the empty-page watch and its verdict (#3871): ${name}`, async t => {
  let release;
  const watchWait = new Promise(resolve => { release = resolve; });
  const r = await rig(t, {answers: [{role: 'no-form', kind: 'posting', by: 'ai'}], counts: [{...shape, fields: 0}], ruled: 'no-form', watchWait, ...options});
  const running = r.run();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(lines(r.calls).includes('watching a page judged without a form'), 'positive control: the page is being watched');
  assert.deepEqual(states(r.calls), before, 'while it is watched');
  assert.equal(named(r.calls, 'mark').at(-1)[2], before.length ? 'no-form' : 'reading', 'the dimmed panel says it reads the page, never "Apply button detected"');
  release(); await running;
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(states(r.calls), after);
});


// Why (14 Dec 2026, live check on a real form): the app was told "no form" while this watch was still on; the fields came 2 s later and were filled, but the app had ended the run as "no form".
test('a plain "no form" is told only when the watch has ended without one', async t => {
  const empty = {...shape, fields: 0}, noForm = {role: 'no-form', kind: 'posting', by: 'ai'};
  const late = await rig(t, {answers: [noForm, form], counts: [empty, empty, shape, shape], ruled: 'no-form'});
  await late.run();
  assert.equal(named(late.calls, 'fill').length, 1);
  assert.equal(named(late.calls, 'deadEnd').length, 0, 'the form came: nothing to report');
});
test('positive control: a page that never shows a form is told once, after the watch', async t => {
  const never = await rig(t, {answers: [{role: 'no-form', kind: 'posting', by: 'ai'}], counts: [{...shape, fields: 0}], ruled: 'no-form'});
  await never.run();
  assert.equal(named(never.calls, 'deadEnd').length, 1, 'no form came: the app hears it once');
});

test('an empty page whose watch expires still restarts from the posting', async t => {
  const r = await rig(t, {answers: [{role: 'no-form', kind: 'posting', by: 'ai'}],
    counts: [{...shape, fields: 0}], ruled: 'no-form', other: {why: 'other', needs: ''}, restart: true});
  await r.run();
  assert.equal(named(r.calls, 'fill').length, 0);
  assert.equal(named(r.calls, 'restart').length, 1, 'the watch must not suppress recovery after it ends');
});


test('leaving the page during its empty-form watch never restarts the user destination', async t => {
  const r = await rig(t, {answers: [{role: 'no-form', kind: 'posting', by: 'ai'}],
    counts: [{...shape, fields: 0}], tabs: [tab, {...tab, url: 'https://elsewhere.example.test/'}],
    ruled: 'no-form', other: {why: 'other', needs: ''}, restart: true});
  await r.run();
  assert.equal(named(r.calls, 'restart').length, 0);
  assert.equal(named(r.calls, 'deadEnd').length, 0);
});


test('Stop during the empty-page watch retires fallback recovery', async t => {
  const r = await rig(t, {answers: [{role: 'no-form', kind: 'posting', by: 'ai'}],
    counts: [{...shape, fields: 0}], stopDuringWatch: true, ruled: 'no-form', other: {why: 'other', needs: ''}, restart: true});
  await r.run();
  assert.equal(named(r.calls, 'restart').length, 0);
  assert.equal(named(r.calls, 'deadEnd').length, 0);
});


test('the bot-check request reaches the person while the field watch is pending', async t => {
  let release;
  const watchWait = new Promise(resolve => { release = resolve; });
  const r = await rig(t, {answers: [{role: 'no-form', kind: 'posting', botCheck: true, by: 'ai'}],
    counts: [{...shape, fields: 0}], ruled: 'no-form', watchWait, other: {why: 'other', needs: ''}, restart: true});
  const running = r.run();
  await new Promise(resolve => setImmediate(resolve));
  const prompts = named(r.calls, 'deadEnd').filter(call => call.some(value => value?.botCheck));
  release();
  await running;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(prompts.length, 1, 'the person must be asked to solve the check before the watch ends');
});


test('query-only changes retain the late form watch', async t => {
  const empty = {...shape, fields: 0};
  const r = await rig(t, {answers: [{role: 'no-form', kind: 'posting', by: 'ai'}, form],
    counts: [empty, empty, shape, shape], tabs: [tab, {...tab, url: 'https://jobs.example.test/apply?check=done'}],
    ruled: 'no-form', other: {why: 'other', needs: ''}, restart: true});
  await r.run();
  assert.equal(named(r.calls, 'fill').length, 1);
  assert.equal(named(r.calls, 'restart').length, 0);
});

// The server run waits while a read is under way (extension/busy.js): the count is on consider() itself, so no caller can be missed.
test('every read is counted while it runs, whoever calls consider()', async t => {
  const r = await rig(t);
  const running = r.run();
  assert.equal(r.reads.now, 1);
  await running;
  assert.equal(r.reads.now, 0);
});
