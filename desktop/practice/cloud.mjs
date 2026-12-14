// npm run practice:cloud -- <staging|real> [new|caught|offline] (in desktop/): the first real test of scheduled runs on our servers, with a made-up person, a made-up CV and our own catching form (lib/cloud-test.js).
//   new      an empty folder, a new made-up install and 6 jobs, all on the catching form of that site; then the app opens. The install id goes to <folder>/install-id.txt (only you can read it), never to this window
//   (none)   the same person again: quit the app to hand a run over, start it again to take the result back
//   caught   opens nothing: asks the site how many Submits the form caught, per job, and what the runs cost so far
//   offline  as `new`, but every address of the site leads nowhere (to look at the start)
// Dev only: not in the installer, and nothing in lib/ imports it. The site refuses this install until it is on its list (jobadabra-web, the workflow "Test · Scheduled runs, one made-up install").
/* global window */   // inside page.evaluate only
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {NOWHERE, TEST_FOLDER, TEST_SITES, cloudTest, hostRule, isCatchingForm} from '../lib/cloud-test.js';
import {EMAIL, testEnv, testJobs} from './cloud-person.js';
import {practiceRefusal} from './gate.js';

const say = text => console.log(`cloud test: ${text}`);

async function caught(site, folder) {
  const settings = JSON.parse(fs.readFileSync(path.join(folder, 'settings.json'), 'utf8')), token = settings.siteTokens?.ai;
  if (!token?.value) throw new Error('this install has no key of the site yet: start the app once first');
  const response = await fetch(`${site}/api/ready/caught`, {headers: {'x-api-key': `JPF1.${token.install}.${token.value}`}});
  if (!response.ok) throw new Error(`the site answered ${response.status}: ${response.status === 404 ? 'this install is not on its list' : 'try again'}`);
  const got = await response.json();
  console.table(Object.entries(got.jobs).map(([job, presses]) => ({job, presses: presses.length, at: presses.map(press => press.at).join(', ')})));
  say(`${got.presses} Submits caught; counted cost so far $${got.costUsd.toFixed(4)}, runs still open may add $${got.stillOpenUsd.toFixed(2)}, the limit is $${got.maxUsd}`);
  const twice = Object.entries(got.jobs).filter(([, presses]) => presses.length > 1);
  if (twice.length) throw new Error(`PRESSED TWICE: ${twice.map(([job]) => job).join(', ')}`);
}

// Why (14 Dec 2026, #4702): our servers take only a job that already has its tailored CV and its letter. Both are the made-up person's fixture PDF, written at every start, so an earlier test person gets them too and no AI is asked.
async function giveFiles(page, folder, urls) {
  const read = async () => (await page.evaluate(() => window.pilot.jobs())).jobs.filter(job => urls.includes(job.url));
  for (const {code} of await read()) for (const dir of [path.join(folder, 'cv', 'tailored'), path.join(folder, 'cover-letter', 'jobs')]) {
    fs.mkdirSync(dir, {recursive: true});
    fs.copyFileSync(path.join(folder, 'cv.pdf'), path.join(dir, `${code.replace(/[^a-z0-9]/gi, '')}.pdf`));
  }
  const ready = (await read()).filter(job => job.tailored && job.letter).length;
  if (ready !== urls.length) throw new Error(`${ready} of ${urls.length} jobs have a tailored CV and a letter`);
}

// The made-up person of a new folder: their strategy, their 6 jobs on our catching form, and each job's files. `parts`: what main loaded from the e2e harness.
async function seedPerson({page, site, folder, jobs, engine, parts}) {
  await page.evaluate(async ({strategy, engine}) => {
    const saved = await window.pilot.saveStrategy(strategy);
    if (!saved?.ok) throw new Error(`the strategy was not saved: ${saved?.error || 'unknown'}`);
    if (engine && (await window.pilot.verifyClaudeCode().catch(() => null))?.authenticated) await window.pilot.setAiEngine('cli');
    await window.pilot.saveSettings({setupDone: true, wizardStep: 'draft', setupFurthest: 'draft', cvName: 'cv.pdf'});
  }, {strategy: parts.applicantDraft(), engine});
  const ctx = {data: (entity, method, kwargs) => parts.storeCall({profile: folder, store: 'sqlite'}, entity, method, kwargs)};
  for (const job of jobs) {
    if (!isCatchingForm(job.url, site)) throw new Error('a test job is not our catching form');
    await parts.addKitJob(ctx, {...job, fit: 90, kit: {answers: [], cover_letter: 'I would like to work at Practice Co.', check_before_sending: [], eligible: true}, description: 'Practice Co in Zurich looks for an office assistant. This job is made up.'});
  }
  await giveFiles(page, folder, jobs.map(job => job.url));
  await page.reload();
  await page.waitForSelector('.view:not([hidden])', {timeout: 30000});
  say(`a made-up person with 6 jobs is ready. Its install id is in ${path.join(folder, 'install-id.txt')}; its e-mail for Always on: ${EMAIL}`);
}

async function main([name, action = ''], folder = path.join(os.tmpdir(), TEST_FOLDER)) {
  if (!Object.hasOwn(TEST_SITES, name) || !['', 'new', 'caught', 'offline'].includes(action)) throw new Error('usage: npm run practice:cloud -- <staging|real> [new|caught|offline]');
  const refusal = practiceRefusal(folder, {name: TEST_FOLDER});
  if (refusal) throw new Error(`refuses to start: ${refusal}`);
  const site = TEST_SITES[name], fresh = ['new', 'offline'].includes(action), mark = path.join(folder, 'cloud-test.json');
  if (!fresh && JSON.parse(fs.readFileSync(mark, 'utf8')).name !== name) throw new Error(`this folder belongs to the other site's test: start it with "${name} new"`);
  if (action === 'caught') return caught(site, folder);
  if (fresh) { fs.rmSync(folder, {recursive: true, force: true}); fs.mkdirSync(folder, {recursive: true, mode: 0o700}); fs.writeFileSync(mark, JSON.stringify({name})); }
  Object.assign(process.env, {E2E_TRACE: '0', E2E_HIDDEN: process.env.E2E_HIDDEN || '0', E2E_ARTIFACTS: path.join(folder, 'artifacts')});
  const [{DESKTOP, launch, initialSettings}, {makeOpenShim}, {storeSettings}, {applicantDraft}, {addKitJob}, {storeCall}, {linkRuntime}] = await Promise.all([import('../e2e/lib/app.mjs'), import('../e2e/lib/extension.mjs'),
    import('../e2e/lib/store.mjs'), import('../e2e/lib/applicant-seed.mjs'), import('../e2e/lib/seed-data.mjs'), import('../e2e/lib/store-call.mjs'), import('../e2e/lib/background-proof.mjs')]);
  const id = crypto.randomUUID();
  if (fresh) {
    fs.writeFileSync(path.join(folder, 'settings.json'), JSON.stringify({...initialSettings(storeSettings('sqlite')), telemetryId: id}));
    fs.writeFileSync(path.join(folder, 'install-id.txt'), id, {mode: 0o600});
    fs.copyFileSync(path.join(import.meta.dirname, '..', 'e2e', 'fixtures', 'cv.pdf'), path.join(folder, 'cv.pdf'));
  }
  const unlinked = linkRuntime(folder);
  if (unlinked) say(`hidden browser: ${unlinked}; Apply will offer its download`);
  // The person's own Chrome stays out of it: `open` writes to a folder and osascript fails, as in practice/launch.mjs.
  const shim = makeOpenShim();
  fs.writeFileSync(path.join(shim.bin, 'osascript'), '#!/bin/sh\nexit 1\n', {mode: 0o755});
  const env = {...testEnv(name, folder), PATH: `${shim.bin}${path.delimiter}${process.env.PATH}`, JOBADABRA_E2E_OPEN_DIR: shim.spool, USER: process.env.USER, ...(process.env.TZ ? {TZ: process.env.TZ} : {})};   // TZ: a zone whose 09:00 or 17:00 is near, so a run starts soon. USER: Claude Code finds its sign-in under it
  if (action === 'offline') { env.JOBADABRA_CLOUD_TEST = 'offline'; for (const name of ['JOBADABRA_SITE', 'JOBADABRA_SITE_URL', 'JOBADABRA_REPORT_URL']) env[name] = NOWHERE; env.JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS = JSON.stringify([hostRule(NOWHERE)]); }
  else if (cloudTest({...process.env, ...env})?.site !== site) throw new Error('refuses to start: the test flag does not count here (lib/cloud-test.js)');
  const held = await launch({profile: folder, env, args: [DESKTOP, '--use-mock-keychain']});   // the app's own sealing key is a stand-in too: this run asks the real Keychain nothing
  const ended = new Promise(resolve => held.app.process().once('exit', resolve));   // not the window's close: a quit hands a run over first, and must not be cut short
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => held.close().finally(() => process.exit(0)));
  const jobs = testJobs(site, fresh ? id : fs.readFileSync(path.join(folder, 'install-id.txt'), 'utf8').trim());
  if (fresh) await seedPerson({page: held.page, site, folder, jobs, engine: action !== 'offline', parts: {applicantDraft, addKitJob, storeCall}});
  else await giveFiles(held.page, folder, jobs.map(job => job.url));
  await held.shot('cloud-test-start');
  say(action === 'offline' ? 'offline: this app reaches no site' : `this app talks to ${site} and can send its own form only. Quit it (⌘Q) to hand a run over`);
  await ended;
  fs.rmSync(path.dirname(shim.bin), {recursive: true, force: true});
  say('the app has quit');
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main(process.argv.slice(2)).then(() => process.exit(0), error => { console.error(`cloud test: ${error.message}`); process.exit(1); });
