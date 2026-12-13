// Guard: privacy — the yes to sending applications to our servers is asked only when it can be used, kept on the site before this computer counts it, and a no is never asked again (lib/cloud-consent-site.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {answer, askFirst, consentState} from '../../../lib/cloud-consent-site.js';
import {CONSENT_VERSION, cloudYes} from '../../../lib/cloud-consent.js';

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
  assert.deepEqual(await consentState(fresh.storage, fresh.options), {open: true, agreed: false, answered: true});
  const back = rig({cloudConsent: {version: CONSENT_VERSION, at: AT}}, {DELETE: 'offline'});
  assert.equal((await answer(back.storage, false, back.options)).ok, false, 'the person hears that the site was not reached');
  assert.equal(cloudYes(back.storage), false, 'and still nothing more is sent');
});
