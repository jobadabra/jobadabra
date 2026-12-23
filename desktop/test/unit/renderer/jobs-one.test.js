// Guard: safety — the two ⋯ items that run one job on our servers (renderer/pages/jobs-one.js): a send must never be offered before the app says so, never on a job with an application, and never go without its question.
import assert from 'node:assert/strict';
import {test} from 'node:test';

const sent = [];
let offered = {ok: true, one: false, send: false};
globalThis.window = {pilot: {cloudOneState: async () => offered, cloudOne: async given => { sent.push(given); return {ok: true}; }}};
const {agreeFirst} = await import('../../../renderer/cloud-consent-ask.js');
const {oneItems, refreshOne} = await import('../../../renderer/pages/jobs-one.js');

const JOB = {url: 'https://jobs.example.test/1', title: 'Nurse', company: 'Birch', kit: true};
const items = (job = JOB, more = {}) => oneItems(job, {open: false, ask: async () => true, failed: () => {}, after: async () => {}, ...more});
const offer = async next => { offered = {ok: true, ...next}; await refreshOne(); };

test('nothing is offered until the app says this install has it; "Fill and send" only when the app says so', async () => {
  assert.deepEqual(items(), []);
  await offer({one: true, send: false});
  assert.deepEqual(items().map(item => item.icon), ['cloud-fill']);
  await offer({one: true, send: true});
  assert.deepEqual(items().map(item => item.icon), ['cloud-fill', 'cloud-send']);
  assert.deepEqual(items(JOB, {open: true}), [], 'a job with an application is never run beside it');
  assert.deepEqual(items({...JOB, kit: false}), []);
  assert.deepEqual(items({...JOB, status: 'applied'}), []);
});

test('each item asks first; a no sends nothing; the send is asked as a danger', async () => {
  await offer({one: true, send: true});
  const asked = [];
  for (const item of items(JOB, {ask: async (question, yes, options) => { asked.push([question, yes, options.danger]); return false; }})) await item.run();
  assert.equal(sent.length, 0);
  assert.deepEqual(asked.map(each => each[2]), [false, true]);
  assert.match(asked[0][0], /Nurse at Birch\. Nothing is sent/);
  assert.match(asked[1][0], /can’t be undone/);
  for (const item of items()) await item.run();
  assert.deepEqual(sent, [{url: JOB.url, send: false}, {url: JOB.url, send: true}]);
});

// A268 (seen live on 0.9.105, 23 Dec 2026): the press without the yes ended in a toast that said "consent".
async function pressed({answers, said = null, on = true}) {
  await offer({one: true, send: false});
  const calls = [], told = [], pilot = {hostedState: async () => ({on}), cloudOneState: async () => offered, cloudOne: async given => { calls.push(given.url); return answers.shift(); },
    cloudConsent: async word => { if (!word) return {ok: true, open: true, copy: {open: true}}; calls.push(word); return {ok: true}; }};
  const was = globalThis.window.pilot; globalThis.window.pilot = pilot;
  await items(JOB, {agree: () => agreeFirst({pilot, ask: async given => { calls.push(['asked', given]); return said; }}), failed: (...given) => told.push(given), after: async () => { told.push('shown'); }})[0].run();
  globalThis.window.pilot = was;
  return {calls, told};
}
const ASKED = ['asked', {on: true, copy: true}];

test('without the yes the press opens the question; Agree goes on with that same job', async () => {
  assert.deepEqual(await pressed({answers: [{ok: false, code: 'consent'}, {ok: true}], said: 'copy'}), {calls: [JOB.url, ASKED, 'yes-copy', JOB.url], told: ['shown']});
});

test('"Keep search only": no yes is kept, nothing is sent, no error shows', async () => {
  assert.deepEqual(await pressed({answers: [{ok: false, code: 'consent', error: 'Say yes in the app first.'}], said: false}), {calls: [JOB.url, ASKED], told: []});
});

test('Always on is off: no question that would change nothing, and never a second one', async () => {
  assert.deepEqual(await pressed({answers: [{ok: false, code: 'consent'}], on: false}), {calls: [JOB.url], told: [['', {card: 'hosted'}]]});
  assert.deepEqual((await pressed({answers: [{ok: false, code: 'consent'}, {ok: false, code: 'consent'}], said: true})).told, [['']]);
});

test('no code word reaches the person: the site\'s own sentence, ours, or the title alone', async () => {
  const told = async answer => (await pressed({answers: [answer]})).told[0];
  assert.deepEqual(await told({ok: false, code: 'pro', error: 'Runs while your computer is off are part of Pro.'}), ['Runs while your computer is off are part of Pro.']);
  for (const code of ['busy', 'not-ready']) assert.match((await told({ok: false, code}))[0], /^[A-Z].* .*\.$/, code);
  for (const answer of [{ok: false, code: 'refused', error: ''}, {ok: false, code: 'something-new'}, null]) assert.deepEqual(await told(answer), ['']);
  assert.equal(await told({ok: false, code: 'no-answer'}), 'shown', 'they may have it: its card shows it, and nothing says they refused');
});

test('the row says so from the press until our servers answered, and not while the question is open', async () => {
  const seen = [], answers = [{ok: false, code: 'consent'}, {ok: true}], was = globalThis.window.pilot;
  await offer({one: true, send: false});
  globalThis.window.pilot = {hostedState: async () => ({on: true}), cloudOne: async () => { seen.push('press'); return answers.shift(); }};
  await items(JOB, {during: async work => { seen.push('note'); const done = await work(); seen.push('gone'); return done; }, agree: async () => { seen.push('question'); return {ok: true}; }, after: async () => { seen.push('shown'); }})[0].run();
  globalThis.window.pilot = was;
  assert.deepEqual(seen, ['note', 'press', 'gone', 'question', 'note', 'press', 'gone', 'shown']);
});
