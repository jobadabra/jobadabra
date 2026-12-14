// The search report (lib/search-report.js): only listed fields, counts and seconds, nothing a person wrote; sent only with Technical reports on.
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {siteTest} from '../../site-private.js';
import {FIELDS, FAMILIES, READ_METHODS, READ_MEASURES, record, reportSearch} from '../../../lib/search-report.js';
import {create, KINDS} from '../../../lib/telemetry.js';

const storageWith = (settings = {}) => {
  const files = {};
  return {settings: () => settings, saveSettings: next => Object.assign(settings, next), secret: () => '', readText: n => files[n], writeText: (n, t) => { files[n] = t; }};
};
const measured = {family: 'hospitality', country: 'CH', city: 'zurich', in_places: 40, scored: 12, fit70: 3, first_s: 9, tenth_s: 41, first_fit70_s: 77};

test('a search is a telemetry kind', () => assert.ok(KINDS.includes('search')));

test('the record keeps listed fields and drops anything else, including text and wrong shapes', () => {
  const got = record({...measured, title: 'Barista at Acme', link: 'https://x.y/job/1', cv: 'my CV', email: 'a@b.c', in_places: -3, family: 'barista', city: 'https://x.y'}, {nth: 2});
  assert.deepEqual(Object.keys(got).sort(), ['country', 'first_fit70_s', 'first_s', 'fit70', 'nth', 'scored', 'tenth_s']);
  for (const value of Object.values(got)) assert.ok(typeof value === 'number' || /^[A-Z]{2}$/.test(value));
});

test('every listed field is the one the privacy page names, and the family list equals the engine\'s', () => {
  const reads = READ_METHODS.flatMap(method => READ_MEASURES.map(measure => `read_${method}_${measure}`));
  assert.deepEqual(Object.keys(FIELDS).sort(), ['ai_version', 'city', 'country', 'engine', 'family', 'first_fit70_s', 'first_s', 'fit70', 'in_places', 'nth', 'result', 'run_scored', 'runs_to_fit70', 'scored', 'tenth_s', 'time_up', 'trigger', ...reads].sort());
  const readPy = readScreenSource(new URL('../../../../src/read_methods.py', import.meta.url), 'utf8');
  assert.deepEqual(READ_METHODS, readPy.match(/^METHODS = \(([^)]*)\)/m)[1].match(/'(\w+)'/g).map(s => s.slice(1, -1)), 'the engine names the same methods');
  assert.deepEqual(READ_MEASURES, readPy.match(/^MEASURES = \(([^)]*)\)/m)[1].match(/'(\w+)'/g).map(s => s.slice(1, -1)));
  assert.equal(record({}, {read_browser_sources: 3, read_browser_host: 5, read_feed_api_s: -1}).read_browser_sources, 3);
  assert.deepEqual(Object.keys(record({}, {read_browser_sources: 3, read_unknown_sources: 1, read_feed_api_s: -1})), ['read_browser_sources'], 'an unlisted method or a negative count is dropped');
  const py = readScreenSource(new URL('../../../../src/role_kinds.py', import.meta.url), 'utf8').match(/^KINDS = \(([^)]*)\)/m)[1].match(/'(\w+)'/g).map(s => s.slice(1, -1));
  assert.deepEqual(FAMILIES, py);
});

test('one report per finished run: the nth search and the runs until the first 70+; off or failed: nothing', async () => {
  const storage = storageWith(), telemetry = create(storage, {version: '1', fetcher: async () => ({ok: true})});
  const answers = [{...measured, fit70: 0}, measured, measured];
  const exec = async () => ({code: 0, stdout: `noise\n${JSON.stringify(answers.shift())}\n`});
  const a = await reportSearch(storage, telemetry, {startedAt: 't', ok: true, trigger: 'first'}, exec);
  const b = await reportSearch(storage, telemetry, {startedAt: 't', ok: true, trigger: 'you'}, exec);
  const c = await reportSearch(storage, telemetry, {startedAt: 't', ok: true, trigger: 'schedule'}, exec);
  assert.deepEqual([a.kind, a.nth, a.runs_to_fit70], ['search', 1, undefined]);
  assert.deepEqual([b.nth, b.runs_to_fit70, c.nth, c.runs_to_fit70], [2, 2, 3, 2]);
  assert.equal(c.result, 'done');
  storage.saveSettings({telemetry: false});
  assert.equal(await reportSearch(storage, telemetry, {startedAt: 't', ok: true}, async () => assert.fail('no measuring when reports are off')), null);
});

// Why (15 Dec 2026, owner: "Yes, add both"): a search cut at its time limit read "done, 0 scored", the same as one that found nothing new, and no one could tell which Antigravity ran.
test('a report says that its time ran out, how many jobs the whole search scored and the AI tool\'s version number only', async () => {
  const send = async (info, engine, version) => {
    const storage = storageWith({aiEngine: engine}), telemetry = create(storage, {version: '1', fetcher: async () => ({ok: true})});
    const exec = async () => ({code: 0, stdout: JSON.stringify({...measured, scored: 0, run_scored: 14})});
    return reportSearch(storage, telemetry, {startedAt: 't', ok: true, ...info}, exec, undefined, async () => version);
  };
  const cut = await send({endedByTime: true}, 'antigravity', '1.2.1');
  assert.deepEqual([cut.time_up, cut.scored, cut.run_scored, cut.ai_version], [1, 0, 14, '1.2.1']);
  const whole = await send({}, 'antigravity', '');
  assert.deepEqual([whole.time_up, whole.ai_version], [0, undefined]);
  for (const odd of ['1.2', '1.2.1 (Ann)', 'v1.2.1']) assert.equal((await send({}, 'antigravity', odd)).ai_version, undefined);
});

test('the AI tool\'s version is read from its own --version, digits only, and never asked when the AI is no tool on this computer', async () => {
  const {toolVersion} = await import('../../../lib/ai/tool-version.js');
  const says = text => (file, args, options, done) => { assert.deepEqual(args, ['--version']); done(null, text); };
  const binaries = {antigravity: () => '/x/agy', codex: () => '/x/codex', cli: () => ''};
  assert.equal(await toolVersion('antigravity', {binaries, run: says('agy version 1.1.0 (build ann@mac)\n')}), '1.1.0');
  assert.equal(await toolVersion('codex', {binaries, run: says('codex-cli 0.98.0')}), '0.98.0');
  assert.equal(await toolVersion('codex', {binaries, run: (file, args, options, done) => done(new Error('no'))}), '');
  const never = () => assert.fail('nothing to run');
  assert.deepEqual([await toolVersion('cli', {binaries, run: never}), await toolVersion('api', {binaries, run: never})], ['', '']);
});

test('a failed or stopped search sends only its outcome: no measuring, no count of searches', async () => {
  const storage = storageWith({searchReport: {n: 2, toFit: 2}}), telemetry = create(storage, {version: '1', fetcher: async () => ({ok: true})});
  const exec = async () => assert.fail('a search that did not finish is not measured');
  const failed = await reportSearch(storage, telemetry, {startedAt: 't', ok: false, trigger: 'schedule'}, exec);
  const stopped = await reportSearch(storage, telemetry, {startedAt: 't', ok: false, stopped: true, trigger: 'you'}, exec);
  assert.deepEqual([failed.kind, failed.result, failed.trigger, failed.nth, failed.in_places], ['search', 'failed', 'schedule', undefined, undefined]);
  assert.deepEqual([stopped.result, stopped.trigger], ['stopped', 'you']);
  assert.deepEqual(storage.settings().searchReport, {n: 2, toFit: 2});
});

test('a search that cannot be measured says why in the app log, never silently', async () => {
  const lines = [], storage = storageWith(), telemetry = create(storage, {version: '1', fetcher: async () => ({ok: true})});
  const say = (area, message, data) => lines.push([area, message, data]);
  const exit1 = async () => ({code: 1, stdout: ''}), garbage = async () => ({code: 0, stdout: 'not json'});
  assert.equal(await reportSearch(storage, telemetry, {startedAt: 't', ok: true}, exit1, say), null);
  assert.equal(await reportSearch(storage, telemetry, {startedAt: 't', ok: true}, garbage, say), null);
  assert.equal(lines.length, 2);
  assert.ok(lines.every(([area, message]) => area === 'telemetry' && /search report not sent/.test(message)));
  assert.equal(storage.settings().searchReport, undefined);   // a report that was not made does not count as a search
});

test('Settings and the privacy page both say that search counts and times are sent', () => {
  const read = file => readScreenSource(new URL(file, import.meta.url), 'utf8');
  assert.match(read('../../../renderer/index.html'), /After each search: how many jobs it found and scored, how many seconds it took, whether it stopped at its time limit, and your AI tool's version/);
});

siteTest('the privacy page says that search counts and times are sent', () => {
  const read = file => readScreenSource(new URL(file, import.meta.url), 'utf8');
  assert.match(read('../../web/public/privacy.html'), /after each search how many jobs it found in your places/);
});
