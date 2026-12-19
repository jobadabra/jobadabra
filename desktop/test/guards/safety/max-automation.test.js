// Guard: safety — a job kept at Background is never sent by Full automation: without this, a form that met a CAPTCHA or a sign-in wall could be pressed by the app.
// Owner, 19 Dec 2026 ("Yes, as written", "Yes, with these changes"): each job carries max_automation full | background; a captcha the person must solve or a sign-in wall
// seen on its form sets background for good; a job runs at the lower of the batch's pick and its own max. Code: renderer/max-automation.js and its four users.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {BACKGROUND, FULL, lowerMode, maxOfRead, storedMax, withMax} from '../../../renderer/max-automation.js';
import {splitBatch} from '../../../renderer/apply-split.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {createReadiness} from '../../../lib/apply-readiness.js';

const simple = {eligible: true, captcha: false, login: false, accountCreation: false, simple: true, why: '', questions: [], match: {missing: [], unnamed: 0, unjudged: 0}};
const config = {mode: 'auto', chosenAt: '2026-12-19T10:00:00Z', autoConfirmedAt: '2026-12-19T10:00:01Z', answers: 'facts', auto: {waitMin: 0}};
const proof = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p1'};

test('what lowers a job for good: a page-covering bot check or a sign-in wall; not a frame that may need a check, not an unjudged read', () => {
  assert.equal(maxOfRead({...simple, captcha: true, simple: false, why: 'captcha'}), BACKGROUND);
  assert.equal(maxOfRead({...simple, login: true, simple: false, why: 'login'}), BACKGROUND);
  assert.equal(maxOfRead({...simple, captcha: true, simple: false, why: 'check'}), FULL, 'a frame that may need a check is not a captcha seen');
  assert.equal(maxOfRead({eligible: true, captcha: null, login: null}), FULL, 'not judged = not lowered');
  assert.equal(lowerMode('auto', BACKGROUND), 'fill');
  assert.deepEqual(['fill', 'check'].map(pick => lowerMode(pick, BACKGROUND)), ['fill', 'check'], 'never raised');
  const text = withMax(JSON.stringify({v: 2, read: simple}), BACKGROUND);
  assert.equal(storedMax(text), BACKGROUND);
  assert.deepEqual(JSON.parse(text).read, simple, 'the check it is kept on is unchanged');
});

test('a Full automation batch never puts a Background job, or a captcha form, in its automatic group', () => {
  const jobs = [{url: 'a'}, {url: 'b', maxAutomation: BACKGROUND}, {url: 'c', apply_readiness: withMax('', BACKGROUND)}, {url: 'd'}];
  const reads = {a: simple, b: simple, c: simple, d: {...simple, captcha: true, simple: false, why: 'captcha'}};
  const split = splitBatch(jobs, url => reads[url]);
  assert.deepEqual(split.auto.map(entry => entry.job.url), ['a']);
  assert.deepEqual(split.fill.map(entry => entry.job.url), ['b', 'c', 'd']);
});

function rig() {
  const apps = new Map(), sections = new Map(), events = [], logs = [], broken = {update: false, get: false};
  let id = 0;
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications') {
      if (broken[method]) throw new Error('the store is busy');
      if (method === 'get') return apps.get(args.url) || null;
      if (method === 'list') return [...apps.values()];
      if (method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
      if (method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
      if (method === 'update') { const app = [...apps.values()].find(one => one.id === args.app_id); Object.assign(app, args.fields); return null; }
    }
    if (entity === 'matches' && method === 'get') return null;
    if (entity === 'events' && method === 'list') return events.filter(e => !args.kind || e.kind === args.kind);
    if (entity === 'events' && method === 'add') { const row = {...args, id: `e${++id}`}; events.push(row); return row; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const add = (suffix, extra = {}) => {
    const job = {id: `job-${suffix}`, url: `https://jobs.example.test/${suffix}`, fit: 90, company: 'Fictional Cloud', stage: 'Kit ready', ...extra};
    apps.set(job.url, job);
    sections.set(`${job.id}:📝 Application kit`, '```json\n{"eligible":true,"answers":[]}\n```');
    return job;
  };
  const time = Date.parse('2026-12-19T12:00:00Z');
  return {add, apps, broken, logs, store: createBackgroundApplyStore({}, {log: (...line) => logs.push(line), call, now: () => time, realNow: () => time, uuid: () => `attempt-${++id}`, stopped: () => false})};
}

test('the queue runs a Background job at Background under a Full automation pick, and the store never lets it submit', async () => {
  const {add, store} = rig(), job = add('kept', {apply_readiness: withMax('', BACKGROUND)});
  const row = await store.queue(job.url, 's1', 'auto', config);
  assert.equal(row.mode, 'fill');
  assert.equal(row.autoConfirmedAt, undefined, 'no Full automation confirmation rides on it');
  assert.equal((await store.claim(job.url, 's1', 'o1')).ok, true);
  await store.ready(job.url, 's1', 'o1', proof);
  assert.equal((await store.reserve(job.url, 's1', 'o1', proof, config)).submit, false);
});

test('a CAPTCHA met during a fill keeps the job at Background for good, when it is seen; the next Full automation pick fills it only', async () => {
  const {add, apps, store} = rig(), job = add('captcha');
  await store.queue(job.url, 's1', 'auto', config);
  await store.claim(job.url, 's1', 'o1');
  const handed = await store.ready(job.url, 's1', 'o1', {...proof, answer: 'blocked', botCheck: true});
  assert.equal(handed.reason, 'captcha_runtime', JSON.stringify(handed));
  assert.equal(storedMax(apps.get(job.url).apply_readiness), BACKGROUND, 'set at the moment the CAPTCHA was seen');
});

test('a failed write of the limit is logged and never lets the job send itself later: the hand-off keeps it and the next queue stores it', async () => {
  const {add, apps, broken, logs, store} = rig(), job = add('busy');
  await store.queue(job.url, 's1', 'auto', config);
  await store.claim(job.url, 's1', 'o1');
  broken.update = true;
  const handed = await store.ready(job.url, 's1', 'o1', {...proof, answer: 'blocked', botCheck: true});
  assert.equal(handed.reason, 'captcha_runtime', 'the person still gets the form');
  assert.equal(storedMax(apps.get(job.url).apply_readiness), FULL, 'the check was not written');
  assert.equal(logs.length, 1, 'and the failure is said');
  await store.handoff(job.url, 's1', 'o1', 'cancelled');   // the person ends that run, then picks the job again for Full automation
  broken.update = false;
  const again = await store.queue(job.url, 's2', 'auto', config);
  assert.equal(again.session, 's2', 'a new run');
  assert.equal(again.mode, 'fill');
  assert.equal(again.maxAutomation, BACKGROUND);
  assert.equal(storedMax(apps.get(job.url).apply_readiness), BACKGROUND, 'the check says it now');
});

test('a check that finds the captcha keeps the job at Background; a later clean check never takes it back', async () => {
  const job = {url: 'https://jobs.example.test/r', code: 'ab12', title: 'SRE', kit: true, posted_at: '2026-12-01'};
  let record = {id: 'r1', apply_readiness: ''}, read = {...simple, captcha: true, simple: false, why: 'captcha'};
  const storage = {settings: () => ({}), saveSettings: () => {}};
  const readiness = createReadiness({storage, clock: () => new Date('2026-12-19T10:00:00Z'), prepareKit: async () => ({ok: true}), readForm: async () => read,
    match: async asked => Object.fromEntries(asked.map(item => [item.url, {missing: [], unjudged: 0, unnamed: 0}])), compare: async () => ({}), cannotRead: () => '',
    call: async (_, entity, method, kwargs) => { if (method === 'get') return record; record = {...record, ...kwargs.fields}; return record; }});
  await readiness.checkOne(job);
  assert.equal(storedMax(record.apply_readiness), BACKGROUND, 'the captcha the check saw');
  read = simple;
  record = {...record, apply_readiness: JSON.stringify({...JSON.parse(record.apply_readiness), posted: 'another posting'})};   // the stored check is stale, so a fresh read is made
  await readiness.checkOne(job);
  assert.equal(JSON.parse(record.apply_readiness).read.simple, true, 'the new check was stored');
  assert.equal(storedMax(record.apply_readiness), BACKGROUND, 'kept for good');
});
