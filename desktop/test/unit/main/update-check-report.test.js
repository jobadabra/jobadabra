// The look for a newer version says what it found or why it failed (lib/update-check-report.js): once per version, at most daily, never for a computer that is offline, never an error's text.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createAppUpdates} from '../../../lib/app-updates.js';
import {startFlowHealth} from '../../../lib/flow-health.js';
import {checkReason, createCheckReport, FAILED_EVERY_MS, LOGGED_EVERY_MS} from '../../../lib/update-check-report.js';
import {check} from '../../../lib/updater.js';

function rig({online = true, enabled = true} = {}) {
  const reports = {on: enabled};
  const sent = [], lines = [], settings = {}, clock = {at: 1e12};
  const storage = {settings: () => settings, saveSettings: patch => { Object.assign(settings, patch); }, readText: () => '', writeText: () => {}};
  startFlowHealth({storage, version: '0.9.119', record: (kind, fields) => sent.push(fields), track: () => {}, enabled: () => reports.on, now: () => clock.at});
  const report = createCheckReport({storage, log: (_, line) => lines.push(line), route: 'windows', online: async () => online, now: () => clock.at});
  const ends = () => sent.filter(fields => fields.act === 'end').map(({flow, outcome, reason}) => ({flow, outcome, reason}));
  return {report, ends, sent, lines, settings, clock, reports};
}
const failure = (code, message = 'x') => Object.assign(new Error(message), {cause: {code}});

test('an offer is reported once per version', t => {
  t.after(() => startFlowHealth(null));
  const {report, ends} = rig();
  report.found('0.9.121');
  report.found('0.9.121');
  report.found('0.9.122');
  assert.deepEqual(ends(), Array(2).fill({flow: 'update-check', outcome: 'ok', reason: 'offered'}));
});

test('a failed check is reported at most once a day, logged at most once an hour, with a fixed word only', async t => {
  t.after(() => startFlowHealth(null));
  const {report, ends, sent, lines, clock} = rig();
  const secret = new Error('GitHub answered 503 at C:\\Users\\someone https://example.test/x');
  for (let i = 0; i < 12; i++) { await report.failed(secret); clock.at += 5 * 60 * 1000; }
  assert.equal(ends().length, 1);
  assert.equal(lines.length, 1);
  clock.at += LOGGED_EVERY_MS;
  await report.failed(secret);
  assert.equal(lines.length, 2);
  clock.at += FAILED_EVERY_MS;
  await report.failed(secret);
  assert.deepEqual(ends(), Array(2).fill({flow: 'update-check', outcome: 'failed', reason: 'server'}));
  assert.doesNotMatch(JSON.stringify([sent, lines]), /someone|example|503/);
});

test('an offline computer is logged and never counted', async t => {
  t.after(() => startFlowHealth(null));
  const off = rig({online: false});
  await off.report.failed(new Error('GitHub answered 503'));
  assert.deepEqual([off.ends(), off.settings.updateCheckFailedAt, off.lines], [[], undefined, ['the check for a newer version failed: offline']]);
  const on = rig();
  await on.report.failed(failure('ENOTFOUND', 'fetch failed'));
  assert.deepEqual(on.ends(), []);
});

test('with Technical reports off nothing leaves; the log still says it', async t => {
  t.after(() => startFlowHealth(null));
  const {report, sent, lines} = rig({enabled: false});
  report.found('0.9.121');
  await report.failed('no-installer');
  assert.deepEqual([sent, lines.length], [[], 1]);
});

test('what was not sent is not marked as told: it is reported once reports are on', async t => {
  t.after(() => startFlowHealth(null));
  const {report, ends, reports} = rig({enabled: false});
  report.found('0.9.121');
  await report.failed('no-installer');
  reports.on = true;
  report.found('0.9.121');
  await report.failed('no-installer');
  assert.deepEqual(ends().map(({outcome, reason}) => [outcome, reason]), [['ok', 'offered'], ['failed', 'no-installer']]);
});

test('the reason of an error', () => {
  assert.deepEqual([failure('ECONNREFUSED'), new TypeError('fetch failed'), failure('CERT_HAS_EXPIRED'), failure('UNABLE_TO_VERIFY_LEAF_SIGNATURE'), new Error('GitHub answered 403'), failure('EAI_AGAIN')].map(checkReason),
    ['unreachable', 'unreachable', 'signature', 'signature', 'server', 'offline']);
});

test('a newer release with no download for this computer is told, on beta and stable', async () => {
  const release = (version, names, extra = {}) => ({tag_name: `desktop-v${version}`, body: 'Beta-approved (Windows): x', assets: names.map(name => ({name, browser_download_url: 'u', size: 1})), ...extra});
  const run = async (channel, data, platform = 'win32') => {
    let missing = 0;
    const offer = await check('0.9.119', {channel, platform, onMissing: () => { missing++; }, fetcher: async () => ({ok: true, json: async () => data})});
    return [offer?.version || null, missing];
  };
  const good = release('0.9.121', ['Jobadabra-0.9.121-x64.exe'], {prerelease: true});
  assert.deepEqual(await run('beta', [good]), ['0.9.121', 0]);
  assert.deepEqual(await run('beta', [release('0.9.122', [], {prerelease: true}), good]), ['0.9.121', 1]);
  assert.deepEqual(await run('beta', [release('0.9.120', [], {prerelease: true}), good]), ['0.9.121', 0], 'an older gap under a complete offer is no failure');
  assert.deepEqual(await run('stable', release('0.9.122', ['Jobadabra-0.9.122-arm64.zip'])), [null, 1]);
  assert.deepEqual(await run('stable', release('0.9.114', [])), [null, 0], 'an older release is no matter');
  assert.deepEqual(await run('stable', release('0.9.122', []), 'linux'), [null, 0]);
});

test('the app\'s own check reports the offer it shows and the look that failed', async t => {
  t.after(() => startFlowHealth(null));
  const {ends, settings} = rig(), clock = {at: 2e12};
  let answer = async () => ({version: '0.9.121', url: 'u'});
  const updates = createAppUpdates({Menu: {setApplicationMenu: () => {}, buildFromTemplate: () => ({})}, track: () => {}, getTelemetry: () => null, getWindow: () => null, toWindow: () => {},
    updater: {check: (...args) => answer(...args)}, online: async () => true, now: () => clock.at,
    app: {isPackaged: true, getVersion: () => '0.9.119', name: 'Jobadabra'}, getStorage: () => ({settings: () => settings, saveSettings: patch => Object.assign(settings, patch)})});
  await updates.checkForUpdate();
  await updates.checkForUpdate();
  answer = async () => { throw new Error('GitHub answered 500'); };
  await updates.checkForUpdate();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(ends().map(({outcome, reason}) => [outcome, reason]), [['ok', 'offered'], ['failed', 'server']]);
});

test('a missing download was learnt from GitHub, so it is never relabelled offline', async t => {
  t.after(() => startFlowHealth(null));
  const {report, ends} = rig({online: false});
  await report.failed('no-installer');
  assert.deepEqual(ends().map(({outcome, reason}) => [outcome, reason]), [['failed', 'no-installer']]);
});

test('two failed checks at once send one report', async t => {
  t.after(() => startFlowHealth(null));
  const {report, ends} = rig();
  await Promise.all([report.failed(new Error('GitHub answered 500')), report.failed(new Error('GitHub answered 500'))]);
  assert.equal(ends().length, 1);
});

test('a step that fails here after the look worked is not a failed check', async t => {
  t.after(() => startFlowHealth(null));
  const {ends, settings} = rig();
  const updates = createAppUpdates({Menu: {setApplicationMenu: () => {}, buildFromTemplate: () => ({})}, track: () => {}, getTelemetry: () => null, getWindow: () => null,
    toWindow: () => { throw new Error('the window is gone'); },
    updater: {check: async () => ({version: '0.9.121', url: 'u'})}, online: async () => true, now: () => 2e12,
    app: {isPackaged: true, getVersion: () => '0.9.119', name: 'Jobadabra'}, getStorage: () => ({settings: () => settings, saveSettings: patch => Object.assign(settings, patch)})});
  assert.equal((await updates.checkForUpdate()).ok, false);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(ends(), []);
});
