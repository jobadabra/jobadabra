// Guard: privacy — the yes to sending applications to our servers is asked only when it can be used, kept on the site before this computer counts it, and a no is never asked again (lib/cloud-consent-site.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {answer, askFirst, consentState, repeatNo} from '../../../lib/cloud-consent-site.js';
import {CONSENT_VERSION, cloudYes} from '../../../lib/cloud-consent.js';
import {lookOnce} from '../../../lib/cloud-runs-wire.js';

const AT = '2026-12-13T10:00:00.000Z';
function rig(settings = {}, answers = {}) {
  let mine = settings;
  const calls = [];
  const storage = {settings: () => mine, saveSettings: patch => { mine = {...mine, ...patch}; }, secret: name => (name === 'ANTHROPIC_API_KEY' ? 'JPF1.install-0001.tok' : '')};
  const fetcher = async (url, {method}) => {
    calls.push(`${method} ${new URL(url).pathname}`);
    const given = answers[method] ?? {ok: true, open: true, version: CONSENT_VERSION, agreedAt: AT};
    if (given === 'offline') throw new Error('offline');
    return Response.json(given, {status: given.status || 200});
  };
  return {storage, calls, options: {fetcher}, now: () => mine};
}

test('it asks only when the site takes applications in these very words, Always on is off, and no yes is kept', async () => {
  const asks = (settings, get) => { const {storage, options} = rig(settings, get ? {GET: get} : {}); return askFirst(storage, options); };
  assert.equal(await asks({}), CONSENT_VERSION);
  assert.equal(await asks({}, {ok: true, open: false, version: CONSENT_VERSION}), 0, 'the owner\'s switch is off: nobody sees the question');
  assert.equal(await asks({}, {ok: true, open: true, version: CONSENT_VERSION + 1}), 0, 'the site holds newer words than this app can show');
  assert.equal(await asks({}, {status: 404, error: 'no route'}), 0);
  assert.equal(await asks({}, 'offline'), 0);
  assert.equal(await asks({hostedSearch: {on: true}}), 0, 'already on: asked once at start instead');
  assert.equal(await asks({cloudConsent: {version: CONSENT_VERSION, at: AT}}), 0);
  assert.equal(await asks({cloudConsent: {version: CONSENT_VERSION, no: AT}}), CONSENT_VERSION, 'turning Always on on anew asks again');
});

test('a yes counts here only after the site kept it', async () => {
  const good = rig();
  assert.deepEqual(await answer(good.storage, true, good.options), {ok: true});
  assert.deepEqual(good.now().cloudConsent, {version: CONSENT_VERSION, at: AT});
  assert.equal(cloudYes(good.storage), true);
  for (const PUT of ['offline', {status: 409, error: 'other words'}, {status: 404, error: 'not available yet'}]) {
    const bad = rig({}, {PUT});
    assert.equal((await answer(bad.storage, true, bad.options)).ok, false);
    assert.equal(cloudYes(bad.storage), false);
  }
});

test('a no is kept, is never asked again, and takes an earlier yes back even when the site does not answer', async () => {
  const fresh = rig({hostedSearch: {on: true}});
  assert.deepEqual(await answer(fresh.storage, false, fresh.options), {ok: true});
  assert.deepEqual(fresh.calls, [], 'the site never had a yes');
  assert.deepEqual(await consentState(fresh.storage, fresh.options), {open: true, agreed: false, answered: true, owed: false, refused: ''});
  const back = rig({cloudConsent: {version: CONSENT_VERSION, at: AT}}, {DELETE: 'offline'});
  assert.equal((await answer(back.storage, false, back.options)).ok, false, 'the person hears that the site was not reached');
  assert.equal(cloudYes(back.storage), false, 'and still nothing more is sent');
  assert.equal((await repeatNo(back.storage, back.options)).ok, false);
  const online = {fetcher: async (url, {method}) => { back.calls.push(`${method} again`); return Response.json({ok: true}); }};
  assert.equal((await repeatNo(back.storage, online)).ok, true, 'told again until the site confirms: its yes never outlives the person\'s');
  await repeatNo(back.storage, online);
  assert.deepEqual(back.calls, ['DELETE /api/ready/consent', 'DELETE /api/ready/consent', 'DELETE again'], 'and not after that');
  assert.equal(typeof back.now().cloudConsent.no, 'string');
  const changed = rig({cloudConsent: {version: CONSENT_VERSION, at: AT}}, {DELETE: 'offline'});
  await answer(changed.storage, false, changed.options);
  await answer(changed.storage, true, changed.options);
  await repeatNo(changed.storage, changed.options);
  assert.deepEqual(changed.calls.map(call => call.split(' ')[0]), ['DELETE', 'PUT'], 'a new yes ends the repeating');
});

test('the minute look tells an unconfirmed no again, and collects the results before the site deletes its copies', async () => {
  const steps = [], runs = {back: async () => steps.push('back'), beforeDelete: async () => steps.push('results'), afterDelete: async () => { steps.push('after'); return 0; }};
  const before = rig({cloudConsent: {version: CONSENT_VERSION, at: AT}}, {DELETE: 'offline'});
  await answer(before.storage, false, before.options);
  assert.equal((await consentState(before.storage, before.options)).owed, true, 'Settings says that the copies are not confirmed as deleted');
  const {storage, options} = rig(JSON.parse(JSON.stringify(before.now())));   // the app was quit and started again: only its saved settings are left
  const tell = () => { steps.push('no'); return repeatNo(storage, options); };
  await lookOnce(storage, runs, {}, {tell, auto: null});
  await lookOnce(storage, runs, {}, {tell, auto: null});
  assert.deepEqual(steps, ['results', 'no', 'after', 'back'], 'confirmed once, then the usual look');
});

test('a late confirmation of an older no never ends the repeating of a newer one', async () => {
  const {storage, now} = rig({cloudConsent: {version: CONSENT_VERSION, no: AT, owed: true}});
  const newer = {version: CONSENT_VERSION, no: '2026-12-13T10:00:05.000Z', owed: true};   // yes and no again while the first answer was on its way
  await repeatNo(storage, {fetcher: async () => { storage.saveSettings({cloudConsent: newer}); return Response.json({ok: true}); }});
  assert.deepEqual(now().cloudConsent, newer, 'still owed: told again at the next look');
});

// Seen in the app (13 Dec 2026): Schedules promised "your Mac can be off" to a person on the Free plan.
test('the state says why a run would not be taken; no answer is never a promise, an older site says nothing', async () => {
  const refused = async get => { const {storage, options} = rig({cloudConsent: {version: CONSENT_VERSION, at: AT}}, {GET: get}); return (await consentState(storage, options)).refused; };
  const site = {ok: true, open: true, version: CONSENT_VERSION};
  assert.deepEqual([await refused({...site, refused: 'pro'}), await refused({...site, refused: ''}), await refused(site), await refused({...site, open: false}), await refused('offline'), await refused({status: 500})],
    ['pro', '', '', 'off', 'unknown', 'unknown']);
});
