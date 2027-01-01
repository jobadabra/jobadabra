// Journey (1 Jan 2027): the account moved to our database and this computer is signed out. Full automation's Send waits and the card says why; once signed in again, the same attempt goes, also after a restart.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {attemptOf, createSendOwner} from '../lib/send-owner.js';

const URL = 'https://jobs.example.test/moved', OWNER = 'hidden-browser', NOW = Date.parse('2027-01-01T12:00:00Z');
const judged = {answer: 'ready', step: 'final', submitControl: 'Send application', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p1'};
const config = {mode: 'auto', chosenAt: '2027-01-01T10:00:00Z', autoConfirmedAt: '2027-01-01T10:00:01Z', auto: {waitMin: 0}};

/** The app's own store on a ready job; `site(body)` answers the lock. -> the store, new each time as after a restart. */
function world(site, mode) {
  const sections = new Map([['job-1:📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [], kept = {};
  const storage = {settings: () => kept, saveSettings: patch => Object.assign(kept, patch)};
  const call = async (_s, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return args.url === URL ? {id: 'job-1', url: URL, stage: 'Kit ready', fit: 90} : null;
    if (method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
    if (method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, args.markdown); return null; }
    if (entity === 'events') return method === 'add' ? (events.push(args), args) : events.filter(e => !args.kind || e.kind === args.kind);
    if (entity === 'matches') return null;
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const start = () => { const sendOwner = createSendOwner(storage, {site: async (_storage, body) => site(body), on: () => true, there: () => false, now: () => NOW, log: () => {}});
    return createBackgroundApplyStore(storage, {call, now: () => NOW, realNow: () => NOW, uuid: () => 'attempt-1', sendOwner, log: () => {}}); };
  const ready = async () => {
    const store = start();
    await store.queue(URL, 's1', mode, {...config, mode});
    await store.claim(URL, 's1', OWNER);
    await store.ready(URL, 's1', OWNER, judged);
    return store;
  };
  return {start, ready};
}
const signedOut = body => (['take', 'send'].includes(body.do) ? {ok: false, status: 401, error: 'signed out'} : {ok: true, turn: 1});
const ON_SERVER = {ok: false, status: 409, error: 'server'};

test('scenario: the account moved and this computer is signed out: nothing is pressed, the run says why, and signing in sends the same attempt', async () => {
  let signedIn = false;
  const {start, ready} = world(body => (signedIn ? {ok: true, turn: 1} : signedOut(body)), 'auto');
  const store = await ready();
  const held = await store.reserve(URL, 's1', OWNER, judged, config);
  assert.deepEqual([held.submit, held.reason, held.state], [false, 'waiting', 'waiting_to_submit']);
  const waiting = await store.read(URL);
  assert.deepEqual([waiting.sendWaits, waiting.sendSignedOut], [true, true]);
  signedIn = true;
  const again = start();
  assert.equal((await again.reserve(URL, 's1', OWNER, judged, config)).submit, true);
  const sent = await again.read(URL);
  assert.deepEqual([sent.state, sent.sendWaits, sent.sendSignedOut, sent.siteAttempt], ['submitting', undefined, undefined, attemptOf({session: 's1'})]);
});

for (const who of ['person', 'auto']) {
  test(`scenario: signed in again, the next Send is refused for another reason: the card stops asking to sign in (${who})`, async () => {
    let answer = signedOut;
    const {ready} = world(body => answer(body), who === 'auto' ? 'auto' : 'fill');
    const store = await ready(), press = () => (who === 'auto' ? store.reserve(URL, 's1', OWNER, judged, config) : store.personPress(URL, 's1', async () => ({ok: true})));
    await press();
    assert.equal((await store.read(URL)).sendSignedOut, true);
    answer = body => (body.do === 'take' ? ON_SERVER : {ok: true, turn: 1});
    await press();
    const now = await store.read(URL);
    assert.deepEqual([now.state, now.sendSignedOut, now.sendWaits], ['ready_for_review', undefined, undefined]);
  });
}
