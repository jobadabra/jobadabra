// Guard: safety, privacy — without it the flag of the first real test could turn on in a person's app, on their real folder or Keychain, send a real job, or leave a test app talking to the real site.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {after, test} from 'node:test';
import {NOWHERE, SITE, TEST_FOLDER, TEST_SITES, cloudTest, formTag, handOverRefusal, hostRule, isCatchingForm, siteBase} from '../../../lib/cloud-test.js';
import {isolated} from '../../../lib/keychain.js';
import {formUrl} from '../../../lib/form-address.js';
import {folder as backupFolder} from '../../../lib/backup.js';
import {testEnv, testJobs} from '../../../practice/cloud-person.js';

const desktop = path.resolve(import.meta.dirname, '..', '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-cloud-test-')), folder = path.join(tmp, TEST_FOLDER);
fs.mkdirSync(folder);
after(() => fs.rmSync(tmp, {recursive: true, force: true}));
const on = (change = {}, options = {}) => cloudTest({...testEnv('staging', folder), ...change}, {tmp, ...options});

test('the launcher\'s own environment is a test; each part missing or changed makes it none, and the site the real one', () => {
  assert.deepEqual(on(), {name: 'staging', site: TEST_SITES.staging});
  assert.deepEqual(cloudTest(testEnv('real', folder), {tmp}), {name: 'real', site: SITE});
  const elsewhere = path.join(tmp, 'other'), link = path.join(tmp, 'links', TEST_FOLDER);
  fs.mkdirSync(elsewhere); fs.mkdirSync(path.dirname(link)); fs.symlinkSync(elsewhere, link, 'junction');
  for (const change of [{JOBADABRA_CLOUD_TEST: ''}, {JOBADABRA_CLOUD_TEST: 'https://evil.example'}, {JOBADABRA_CLOUD_TEST: 'constructor'}, {JOBADABRA_E2E: ''}, {JOBADABRA_E2E: 'yes'}, {CI: 'true'}, {JOBADABRA_TWIN: '1'}, {JOBADABRA_DEMO: '1'},
    {JOBADABRA_USER_DATA: ''}, {JOBADABRA_USER_DATA: elsewhere}, {JOBADABRA_USER_DATA: path.join(folder, 'in')}, {JOBADABRA_USER_DATA: path.join(os.homedir(), 'Library', 'Application Support', 'Jobadabra')},
    {JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS: ''}, {JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS: '["--no-sandbox"]'}, {JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS: JSON.stringify([hostRule(SITE)])}]) {
      assert.equal(on(change), null, JSON.stringify(change));
      const env = {...testEnv('staging', folder), ...change};
      if (env.JOBADABRA_CLOUD_TEST && env.JOBADABRA_E2E === '1' && !Object.hasOwn(change, 'CI')) assert.equal(siteBase(env), NOWHERE, `${JSON.stringify(change)}: a test that does not count never falls back to the real site`);
    }
  assert.equal(on({JOBADABRA_USER_DATA: link}, {tmp: path.dirname(link)}), null, 'a link to another folder is not the test folder');
  assert.equal(on({}, {here: '/Applications/Jobadabra.app/Contents/Resources/app.asar/lib'}), null, 'never in an installed app');
  assert.equal(siteBase({}), SITE);
  // The browser reaches two addresses: that site, and this computer, where the extension asks the app for work (13 Dec 2026: without it no form was ever read).
  for (const site of Object.values(TEST_SITES)) assert.equal(hostRule(site), `--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE ${new URL(site).host} , EXCLUDE 127.0.0.1`);
  assert.equal(isolated(testEnv('staging', folder)), true, 'its secrets are a file in its folder, never the Keychain');
  assert.equal(backupFolder('/home/x', () => true, {env: testEnv('staging', folder)}), path.join(folder, 'backups'), 'its backups never reach the real backup folder');
});

test('only our own catching form on that very site is handed over, whatever the list of jobs holds', () => {
  const staging = {name: 'staging', site: TEST_SITES.staging}, form = `${staging.site}/api/ready/form/office-1`;
  assert.equal(handOverRefusal({task: 'fill', jobs: [{url: form}]}, staging), '');
  for (const url of ['https://boards.example.com/1', `${SITE}/api/ready/form/office-1`, `${form}?x=1`, `${staging.site}/api/ready/form/../batch`, `${staging.site}.evil.example/api/ready/form/a`, '', undefined]) {
    assert.notEqual(handOverRefusal({jobs: [{url: form}, {url}]}, staging), '', String(url));
  }
  for (const jobs of [null, 'x', {0: {url: form}}]) assert.notEqual(handOverRefusal({jobs}, staging), '');
  for (const body of [undefined, {version: 1}, {task: 'auto', run: '2026-12-14T08:00'}]) assert.equal(handOverRefusal(body, staging), '', 'a call that names no job');
  assert.equal(handOverRefusal({jobs: [{url: 'https://boards.example.com/1'}]}, null), '', 'a person\'s app is not touched');
  for (const site of Object.values(TEST_SITES)) for (const job of testJobs(site, '11111111-1111-4111-8111-111111111111')) assert.ok(isCatchingForm(job.url, site) && formUrl(job.url) === job.url, job.url);
  assert.equal(formTag('11111111-1111-4111-8111-111111111111'), '54bd74d2ede865e0945f6e79377be8d7', 'the same end as the site makes (jobadabra-web test/unit/api/ready/ready-test-installs.test.js)');
});

// Asks the app's own modules in a process of their own (the site's address is read when they load). -> what reached the network.
function runApp(env) {
  const at = file => JSON.stringify(pathToFileURL(path.join(desktop, 'lib', file)).href);
  const code = `const asked = []; globalThis.fetch = async url => { asked.push(String(url)); return new Response('{"ok":true}'); };
    const recipes = await import(${at('recipes.js')}), hosted = await import(${at('hosted-search.js')}), free = await import(${at('ai-free.js')}), feedback = await import(${at('app-feedback.js')}), on = await import(${at('cloud-on.js')});
    recipes.setSiteOff('the end-to-end journey');
    const storage = {settings: () => ({}), secret: name => (name === 'ANTHROPIC_API_KEY' ? 'JPF1.a.b' : '')};
    const send = url => hosted.call(storage, '/api/ready/batch', {method: 'POST', body: {jobs: [{url}]}});
    const real = await send('https://boards.example.com/1'), form = await send(${JSON.stringify(`${TEST_SITES.staging}/api/ready/form/office-1`)});
    await feedback.send({text: 'made up'}, {storage: {settings: () => ({telemetryId: 'made-up'}), saveSettings: () => {}}, version: '0'});
    console.log(JSON.stringify({asked, real: real.ok, form: form.ok, bases: [free.FREE_BASE, recipes.SITE, feedback.ENDPOINT], install: on.realInstall(), automatic: !recipes.siteIsOff()}));`;
  const {CI: _ci, NODE_TEST_CONTEXT: _context, ...base} = process.env;
  const done = spawnSync(process.execPath, ['--input-type=module', '-e', code], {encoding: 'utf8', env: {...base, TMPDIR: tmp, TEMP: tmp, TMP: tmp, ...env}});
  assert.equal(done.status, 0, done.stderr);
  return JSON.parse(done.stdout.trim().split('\n').pop());
}

test('in the app: the test reaches its one site with our form only; offline it reaches nothing, a press on Send feedback included', () => {
  const site = TEST_SITES.staging;
  assert.deepEqual(runApp(testEnv('staging', folder)), {asked: [`${site}/api/ready/batch`, `${site}/api/feedback`], real: false, form: true, bases: [`${site}/api/ai`, site, `${site}/api/feedback`], install: true, automatic: false});
  assert.deepEqual(runApp({...testEnv('staging', folder), JOBADABRA_CLOUD_TEST: 'offline'}), {asked: [`${NOWHERE}/api/feedback`], real: false, form: false, bases: [`${NOWHERE}/api/ai`, NOWHERE, `${NOWHERE}/api/feedback`], install: false, automatic: false});
});

test('every hand-over goes through the one call that looks at the list again', () => {
  const lib = path.join(desktop, 'lib');
  const direct = fs.readdirSync(lib).filter(name => name.endsWith('.js') && /fetch\w*\([^)]*\/api\/ready\/batch/.test(fs.readFileSync(path.join(lib, name), 'utf8')));
  assert.deepEqual(direct, []);
  const site = fs.readFileSync(path.join(lib, 'ready-site.js'), 'utf8');
  assert.equal((site.match(/'\/api\/ready\/batch'/g) || []).length, (site.match(/call\(storage, '\/api\/ready\/batch'/g) || []).length);
});
