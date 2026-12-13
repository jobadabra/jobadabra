// Guard: privacy — no CV, letter, answers, profile or key of the person's own leaves the computer for our servers without their stored yes (lib/cloud-auto.js, and the check of the top matches): before 13 Dec 2026 every install with Always on posted them when the screen
// locked, the computer slept or the app quit, and nobody had been asked. Driven through the real wiring (lib/cloud-auto-wire.js), so the rule itself is tested, not a flag a test hands in.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {CONSENT_VERSION, cloudYes} from '../../../lib/cloud-consent.js';
import {wireCloudAuto} from '../../../lib/cloud-auto-wire.js';
import {cloudReadOf, keepReadiness} from '../../../lib/apply-readiness-registry.js';
import {registerJobActionsHandlers} from '../../../lib/job-actions-handlers.js';
import {withOwnAi} from '../../../lib/ready-batch.js';

const YES = {version: CONSENT_VERSION, at: '2026-12-13T10:00:00.000Z'};
const OURS = {hostedSearch: {on: true, email: 'ada@example.test'}}, OWN = {cloud: {repo: 'ada/jobadabra'}};   // Always on: on our servers, or on the person's own GitHub
const LEAVING = ['screen locked', 'the Mac sleeps', 'the Mac shuts down', 'the app quits'];
const none = {ok: true, reads: [], submits: [], pending: 0, pendingSubmits: 0};

// One queued Full automation job on a real install; `built` and `asked` count what was read for the batch and which site calls were made.
function rig(settings, {itemState = 'queued', stop = {ok: true}, submits = []} = {}) {
  for (const name of ['JOBADABRA_DEMO', 'JOBADABRA_E2E', 'JOBADABRA_SMOKE', 'CI', 'JOBADABRA_TWIN']) delete process.env[name];   // a real install: elsewhere nothing is sent at all and this test would prove nothing
  let mine = {...settings};
  const built = [], asked = [], marks = [], job = {code: 'J1', url: 'https://jobs.example.test/1', title: 'Role', company: 'Example'};
  const storage = {settings: () => mine, saveSettings: patch => { mine = {...mine, ...patch}; }, secret: () => '', path: name => `/nonexistent/${name}`};
  const cloud = {candidates: async () => [{session: 's1', url: job.url, state: {state: itemState, mode: 'auto', chosenAt: YES.at, autoConfirmedAt: YES.at, queuedAt: 1}}],
    send: async () => { marks.push('sent'); return {state: 'cloud'}; }, unsend: async () => { marks.push('back'); return {state: 'queued'}; }, closeLocal: async () => true, take: async (_, outcome) => { marks.push(outcome.state); return {state: 'needs_user_handoff'}; }};
  const site = {autoSend: async (_, batch) => { asked.push(['autoSend', batch.jobs.length]); return {ok: true}; }, autoRun: async () => { asked.push(['autoRun']); return {ok: true}; }, autoStop: async () => ({ok: true}),
    stop: async (_, code) => { asked.push(['stop', code]); return stop; }, readTake: async () => { asked.push(['readTake']); return {...none, submits}; }};
  const auto = wireCloudAuto({storage, jobs: () => [job], background: () => ({cloud}), site,
    build: async list => { built.push(list.length); return {batch: {contact: {name: 'Ada'}, facts: {profile: 'p'}, jobs: list.map(each => ({id: each.code, url: each.url, cv: 'JVBERi0=', letter: 'Dear', kit: {answers: []}}))}, skipped: []}; }});
  return {auto, built, asked, marks, settings: () => mine};
}

test('Always on without a stored yes: the computer going away reads nothing, marks nothing and calls nobody, in every way it can go', async () => {
  for (const mine of [OURS, {...OURS, cloudConsent: null}, {...OURS, cloudConsent: {...YES, version: CONSENT_VERSION - 1}}, {...OURS, cloudConsent: {version: CONSENT_VERSION}}]) {
    for (const why of LEAVING) {
      const r = rig(mine);
      await r.auto.handOver(why);
      assert.deepEqual([r.built, r.asked, r.marks], [[], [], []], `${why}, ${JSON.stringify(mine.cloudConsent)}`);
    }
  }
});

test('Always on on the person\'s own accounts never sends an application to us, also with a yes', async () => {
  for (const mine of [OWN, {...OWN, cloudConsent: YES}, {...OWN, ...OURS, cloudConsent: YES}]) {
    const r = rig(mine);
    await r.auto.handOver('screen locked');
    assert.deepEqual([r.built, r.asked, r.marks], [[], [], []]);
  }
});

test('with the yes it is handed over, so the two tests above are not green because nothing works', async () => {
  const r = rig({...OURS, cloudConsent: YES});
  await r.auto.handOver('screen locked');
  assert.deepEqual([r.built, r.asked, r.marks], [[1], [['autoSend', 1], ['autoRun']], ['sent']]);
  assert.equal(cloudYes({settings: () => ({cloudConsent: YES})}), true);
});

test('what went out before is still collected without a yes', async () => {
  const sent = {J1: {url: 'https://jobs.example.test/1', session: 's1', at: Date.now(), started: true}};   // clock: relative, the send is fresh against the real clock the module reads
  const r = rig({...OURS, cloudAuto: {night: '2026-12-13', started: true, sent}}, {itemState: 'cloud', submits: []});
  assert.equal(await r.auto.takeBack(), true);
  assert.deepEqual([r.built, r.asked], [[], [['readTake']]]);
});

test('a send the site never answered is not posted again without a yes: the site is told to drop it, and the job comes back only when the site says it did', async () => {
  const sent = {J1: {url: 'https://jobs.example.test/1', session: 's1', at: Date.now()}}, mine = {...OURS, cloudAuto: {night: '2026-12-13', started: false, sent}};   // clock: relative, as above
  const dropped = rig(mine, {itemState: 'cloud'});
  await dropped.auto.takeBack();
  assert.deepEqual([dropped.built, dropped.asked, dropped.marks], [[], [['stop', 'J1']], ['back']]);
  assert.deepEqual(dropped.settings().cloudAuto.sent, {});
  const unsure = rig(mine, {itemState: 'cloud', stop: {ok: false, status: 404}});
  await unsure.auto.takeBack();
  assert.deepEqual([unsure.built, unsure.marks], [[], []], 'the site may hold it: never pressed here too');
  assert.equal(unsure.settings().cloudAuto.sent.J1.started, true, 'out: it ends as "check", as any answer that never came');
});

// The check of the top matches (lib/job-actions-handlers.js, lib/cloud-read.js) posts job links, never a CV. Owner, 13 Dec 2026 (relayed): the person's own Claude key goes with it "Only after their yes".
async function checkTop(settings, answer = {ok: true}) {
  for (const name of ['JOBADABRA_DEMO', 'JOBADABRA_E2E', 'JOBADABRA_SMOKE', 'CI', 'JOBADABRA_TWIN']) delete process.env[name];   // a real install, as above
  let mine = {...settings};
  const files = new Map(), posted = [], handlers = new Map(), repo = mine.cloud?.repo;
  const storage = {settings: () => mine, saveSettings: patch => { mine = {...mine, ...patch}; }, secret: name => (name === 'ANTHROPIC_API_KEY' ? 'sk-ant-nobody' : ''),
    readText: name => { if (!files.has(name)) throw new Error('none'); return files.get(name); }, writeText: (name, text) => { files.set(name, text); }, path: name => `/nonexistent/${name}`};
  let end; const done = new Promise(resolve => { end = resolve; });
  keepReadiness(storage, {cancel: () => {}, storedCheck: async () => null, checkOne: async job => { const check = await cloudReadOf(storage)?.readForm(job); end(); return {kit: {ok: true}, check}; }});
  registerJobActionsHandlers({DEMO: false, allowanceBlock: async () => null, cloud: () => !!repo, ipcMain: {handle: (name, fn) => handlers.set(name, fn)}, log: () => {}, needsNotion: () => null, storage,
    jobsList: async () => ({jobs: [{code: 'J1', url: 'https://jobs.example.test/1', title: 'Role', company: 'Example', status: 'unreviewed', fit: 90}]}),
    cloudSite: {readSend: async (_, jobs, {ai}) => { posted.push(withOwnAi({jobs}, ai)); return answer; }, readStart: async () => ({ok: true}), readStop: async () => ({ok: true}),
      readTake: async () => ({ok: true, pending: 0, reads: [{job: 'J1', state: 'read', read: {simple: true}}]})}});
  const {text} = await handlers.get('command')({}, 'kits');
  if (answer.ok) await done;
  return {text, posted};
}

test('the check of the top matches carries the person\'s own Claude key only with the yes, and never from their own accounts', async () => {
  for (const mine of [OURS, {...OURS, cloudConsent: {...YES, version: CONSENT_VERSION - 1}}, OWN, {...OWN, cloudConsent: YES}]) {
    const {posted} = await checkTop(mine);
    assert.equal(posted.length, 1);
    assert.equal(JSON.stringify(posted).includes('sk-ant-'), false, JSON.stringify(mine));
  }
  const agreed = await checkTop({...OURS, cloudConsent: YES});
  assert.equal(agreed.posted[0].ai.key, 'sk-ant-nobody');
});

test('with the AI credit used up the check says so plainly and is not tried again with the key', async () => {
  const {text, posted} = await checkTop(OURS, {ok: false, status: 402, error: 'Your AI credit is used up. Add credit, or use your own Claude or ChatGPT key (your own key is unlimited).'});
  assert.equal(text, '⚠️ Your AI credit is used up, so our servers can\'t check these forms. Your own Claude key is not sent to our servers.');
  assert.equal(posted.length, 1);
  assert.equal(JSON.stringify(posted).includes('sk-ant-'), false);
});
