// Guard: safety — a job limited to "you press Submit" may run in Full automation again only after a new look at its form found no check, by the page's reader AND the AI; a sign-in wall, or a cause nobody kept, is never lifted.
// Owner, 24 Dec 2026: "yes" to that sentence (CLAUDE.md, Safety). Played on the real store and the real readiness step over a fake engine; no browser, no site, no account.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReadiness} from '../../../lib/apply-readiness.js';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {BACKGROUND, CAPTCHA, FULL, LOOK_AGAIN_MS, WALL, maxWhy, owesLook, storedMax, withMax} from '../../../renderer/max-automation.js';

const AT = Date.parse('2026-12-24T12:00:00Z'), URL_ = 'https://jobs.example.test/a', SECTION = 'a1:Background Apply';
const config = {mode: 'auto', chosenAt: '2026-12-24T10:00:00Z', autoConfirmedAt: '2026-12-24T10:00:01Z', answers: 'facts', auto: {waitMin: 0}};
const simple = {eligible: true, captcha: false, login: false, accountCreation: false, simple: true, why: '', questions: []};
const captcha = {...simple, captcha: true, simple: false, why: 'captcha'};

function rig({text = '', time = AT} = {}) {
  const app = {id: 'a1', url: URL_, fit: 90, company: 'Fictional Cloud', stage: 'Kit ready', posted_at: '2026-12-01', apply_readiness: text}, sections = new Map([['a1:📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]);
  const w = {app, looks: [], broken: '', read: simple, time};
  const call = async (_storage, entity, method, args) => {
    if (w.broken === method) throw new Error('the store is busy');
    if (entity === 'events') return [];
    if (entity !== 'applications') return null;
    if (method === 'get') return {...app};
    if (method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
    if (method === 'set_section') return void sections.set(`${args.app_id}:${args.name}`, args.markdown);
    if (method === 'update') return Object.assign(app, args.fields);
    throw new Error(`unexpected ${method}`);
  };
  const newStore = () => createBackgroundApplyStore({}, {call, log() {}, now: () => w.time, realNow: () => w.time, stopped: () => false});
  w.store = newStore();
  w.restart = () => { w.store = newStore(); };
  w.state = () => JSON.parse(sections.get(SECTION) || 'null');
  const storage = {settings: () => ({}), saveSettings() {}};
  w.readiness = createReadiness({storage, call, clock: () => new Date(w.time), prepareKit: async () => ({ok: true}), readForm: async (_job, {look}) => { w.looks.push(look); return w.read; }, lift: url => w.store.lift(url),
    match: async asked => Object.fromEntries(asked.map(item => [item.url, {missing: [], unjudged: 0, unnamed: 0}])), compare: async () => ({}), cannotRead: () => ''});
  w.check = () => w.readiness.checkOne({url: URL_, kit: true, posted_at: '2026-12-01'});
  // A Full automation run that met `reason` while it filled, then ended by the person.
  w.met = async (reason, end = true) => {
    await w.store.queue(URL_, 's1', 'auto', config);
    await w.store.handoff(URL_, 's1', '', reason);
    if (end) await w.store.handoff(URL_, 's1', '', 'cancelled');
  };
  w.modeNow = async () => (await w.store.queue(URL_, 's2', 'auto', config)).mode;
  return w;
}
const limitedText = why => withMax('', BACKGROUND, why);

test('a check that saw a captcha limits the job; the next look that finds none, by the reader and the AI, frees it, and Full automation takes it again', async () => {
  const w = rig();
  w.read = captcha;
  await w.check();
  assert.deepEqual([storedMax(w.app.apply_readiness), maxWhy(w.app.apply_readiness)], [BACKGROUND, CAPTCHA]);
  w.read = {...simple, checkLook: 'none'};
  await w.check();
  assert.deepEqual(w.looks, [false], 'just looked at: its form is not opened again');
  w.time += LOOK_AGAIN_MS;
  await w.check();
  assert.deepEqual(w.looks, [false, true], 'a week later it is read again, looking for a check');
  assert.equal(storedMax(w.app.apply_readiness), FULL);
  assert.equal(await w.modeNow(), 'auto');
});

test('a check, an unsure answer, no answer and a read that did not look all leave the limit, and the form is not opened again before a week', async () => {
  for (const said of ['check', 'unsure', undefined]) {
    const w = rig({text: limitedText(CAPTCHA)});
    w.read = {...simple, ...(said ? {checkLook: said} : {})};
    await w.check();
    await w.check();
    assert.deepEqual([storedMax(w.app.apply_readiness), w.looks, await w.modeNow()], [BACKGROUND, [true], 'fill'], String(said));
    assert.equal(owesLook(w.app.apply_readiness, AT + LOOK_AGAIN_MS + 1), true, 'looked at again after a week');
  }
});

test('a new look that cannot read the form: the stored check serves for an hour, then the form is opened again; the limit stays', async () => {
  const w = rig();
  w.read = captcha;
  await w.check();
  w.time += LOOK_AGAIN_MS;
  w.read = {unreadable: true, why: 'timeout'};
  await w.check();
  assert.equal((await w.check()).check.captcha, true, 'the stored check');
  assert.deepEqual(w.looks, [false, true]);
  w.time += 61 * 60 * 1000;
  await w.check();
  assert.deepEqual([w.looks, storedMax(w.app.apply_readiness)], [[false, true, true], BACKGROUND]);
});

test('a sign-in wall is never lifted, nor a captcha\'s limit once a sign-in wall was met too, in either order', async () => {
  for (const reasons of [['sign_in_required'], ['captcha_runtime', 'sign_in_required'], ['sign_in_required', 'captcha_runtime']]) {
    const w = rig();
    for (const reason of reasons) { await w.met(reason); w.restart(); }
    w.read = {...simple, checkLook: 'none'};
    await w.check();
    assert.equal(await w.store.lift(URL_), false, reasons.join());
    assert.deepEqual([storedMax(w.app.apply_readiness), await w.modeNow()], [BACKGROUND, 'fill'], reasons.join());
  }
  assert.equal(maxWhy(withMax(limitedText(CAPTCHA), BACKGROUND, WALL)), WALL);
  assert.equal(maxWhy(withMax(limitedText(WALL), BACKGROUND, CAPTCHA)), WALL);
});

test('a limit from before the cause was kept goes only when its own check says captcha; an unknown or unreadable one stays, also after a captcha later', async () => {
  const old = read => JSON.stringify({v: 2, read, maxAutomation: BACKGROUND});
  assert.deepEqual([old(captcha), old(simple), old({...simple, login: true}), old(undefined), '{"cut'].map(text => [storedMax(text), maxWhy(text)]), [CAPTCHA, '', WALL, '', ''].map(why => [BACKGROUND, why]));
  for (const text of [old(simple), '{"cut', withMax(old(simple), BACKGROUND, CAPTCHA)]) {
    const w = rig({text});
    assert.deepEqual([await w.store.lift(URL_), storedMax(w.app.apply_readiness)], [false, BACKGROUND], text);
  }
});

test('a captcha met during a fill: nothing is lifted while that application is open; once it ended, a clean look lifts it on the check and on the hand-off', async () => {
  const w = rig();
  await w.met('captcha_runtime', false);
  assert.deepEqual([w.state().maxAutomation, w.state().maxWhy], [BACKGROUND, CAPTCHA]);
  assert.equal(await w.store.lift(URL_), false, 'the person still has the form');
  assert.equal(storedMax(w.app.apply_readiness), BACKGROUND);
  await w.store.handoff(URL_, 's1', '', 'cancelled');
  w.restart();
  assert.equal(await w.store.lift(URL_), true);
  assert.deepEqual([storedMax(w.app.apply_readiness), w.state().maxAutomation, w.state().maxWhy], [FULL, undefined, undefined]);
  assert.equal(await w.modeNow(), 'auto');
});

test('a write that fails never frees half a job: it stays limited', async () => {
  for (const broken of ['update', 'set_section']) {
    const w = rig();
    await w.met('captcha_runtime');
    w.broken = broken;
    await assert.rejects(w.store.lift(URL_));
    w.broken = '';
    assert.equal(await w.modeNow(), 'fill', broken);
  }
});
