// Guard: privacy — nothing counts as agreed to the server store unless the site kept that yes for the words this app shows; off for everyone until the store ships (lib/store-consent.js).
import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {WHOLE_WORDS, WORDS_VERSION, accountYes, agreed, agreedWhole, consentState, copyKept, erasedHere, forgetPhones, give, held, open, repeatWithdrawn, withdraw} from '../../../lib/store-consent.js';
import {due as askDue, shown} from '../../../lib/store-ask.js';
import {began, moved, notDeletedThere, seen, settle, settled} from '../../../lib/account-move.js';
import {deleteData, turnOff, turnOn} from '../../../lib/hosted-search.js';

const AT = '2026-12-31T10:00:00.000Z';
beforeEach(() => { process.env.JOBADABRA_SERVER_STORE = '1'; });
afterEach(() => { delete process.env.JOBADABRA_SERVER_STORE; });

const site = (store = {}) => ({ok: true, store: {open: true, version: WORDS_VERSION, agreed: false, ...store}});
function rig(answers = {}) {
  let mine = {};
  const calls = [];
  const storage = {settings: () => mine, saveSettings: patch => { mine = {...mine, ...patch}; }, secret: name => (name === 'ANTHROPIC_API_KEY' ? 'JPF1.install-0001.tok' : '')};
  const fetcher = async (url, {method, body}) => {
    calls.push(`${method} ${new URL(url).pathname}${body ? ` ${body}` : ''}`);
    const given = answers[method] ?? (method === 'GET' ? site() : {ok: true, agreedAt: AT});
    if (given === 'offline') throw new Error('offline');
    return Response.json(given, {status: given.status || 200});
  };
  return {storage, calls, options: {fetcher}, answers};
}

test('switched off: no request, never open, never agreed, even with a yes kept on the computer', async () => {
  const {storage, calls, options} = rig();
  storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION}}});
  process.env.JOBADABRA_SERVER_STORE = '0';
  assert.equal(await open(storage, options), false);
  assert.equal(agreed(storage), false);
  assert.equal((await give(storage, options)).ok, false);
  assert.equal((await withdraw(storage, options)).ok, false);
  assert.deepEqual(calls, []);
});

test('Always on turned off here deletes the copy too: no yes is left, and each phone is asked about again', () => {
  const {storage, calls} = rig();
  storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: AT}}, storeAsked: {phones: ['p1']}});
  erasedHere(storage, {ok: true, receipt: 'r-1'});
  assert.deepEqual([agreed(storage), storage.settings().storeAsked.phones, calls], [false, [], []]);
});

// Review of #5549 (31 Dec 2026): a delete answered "no account here" has no receipt, and the yes stayed over a copy that was gone.
test('the yes goes with every delete our servers confirmed, with a receipt or not, is taken back when they did not, and stays when they were never asked', async () => {
  for (const [name, answer, options, stays, owed = false] of [
    ['receipt', {ok: true, everything: true, receipt: 'r-1'}, {}, false],
    ['no receipt', {ok: true, everything: true}, {}, false],
    ['no account there for this computer', {status: 401, error: 'no'}, {}, false],   // nothing of it can be reached again: no debt (1 Jan 2027)
    ['not all deleted', {ok: true}, {}, false, true],
    ['failed', {status: 500, error: 'no'}, {}, false, true],
    ['never asked', {ok: true, everything: true}, {noKey: true}, true],
  ]) {
    const {storage, options: asked} = rig({DELETE: answer});
    storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: AT}}});
    assert.equal(agreed(storage), true, name);
    const {key: _key, ...rest} = asked;
    erasedHere(storage, await deleteData(options.noKey ? {...storage, secret: () => ''} : storage, options.noKey ? rest : asked));
    assert.deepEqual([agreed(storage), !!storage.settings().storeConsent.owed], [stays, owed], name);
  }
  const {storage, calls, options} = rig();   // Always on was never on here: turning it off asks nobody
  storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: AT}}});
  erasedHere(storage, await turnOff(storage, options));
  assert.deepEqual([agreed(storage), calls], [true, []]);
});

test('an account the site does not open it to: asked about once, then nothing is agreed, kept or sent', async () => {
  delete process.env.JOBADABRA_SERVER_STORE;   // the app's own default: on
  const {storage, calls, options} = rig({GET: site({open: false})});
  assert.equal(await open(storage, options), false);
  assert.equal(agreed(storage), false);
  assert.deepEqual(calls.map(call => call.method || 'GET').filter(method => method !== 'GET'), []);
});

test('open only when the site takes the yes in the words this app shows', async () => {
  const good = rig();
  assert.equal(await open(good.storage, good.options), true);
  for (const answer of [site({open: false}), site({version: WORDS_VERSION - 1}), {status: 404, error: 'no'}, 'offline']) {
    const {storage, options} = rig({GET: answer});
    assert.equal(await open(storage, options), false);
  }
});

test('a yes counts here only after the site kept it, with the words\' version', async () => {
  const good = rig();
  assert.deepEqual(await give(good.storage, good.options), {ok: true});
  assert.equal(agreed(good.storage), true);
  assert.deepEqual(good.calls, [`PUT /api/store/consent {"kind":"store","version":${WORDS_VERSION}}`, 'GET /api/account/email']);   // then whose copy it is
  for (const answer of ['offline', {status: 409, error: 'other words', version: 3}, {status: 404, error: 'not available'}]) {
    const bad = rig({PUT: answer});
    assert.equal((await give(bad.storage, bad.options)).ok, false);
    assert.equal(agreed(bad.storage), false);
  }
});

test('taken back: gone here at once, told to the site until it confirms, and a later read cannot bring it back', async () => {
  const {storage, calls, options, answers} = rig();
  await give(storage, options);
  answers.DELETE = 'offline';
  assert.deepEqual(await withdraw(storage, options), {ok: false});
  answers.GET = site({agreed: true, agreedAt: AT});   // the site never heard it
  await consentState(storage, options);
  assert.equal(agreed(storage), false);
  answers.DELETE = {ok: true};
  assert.equal(await repeatWithdrawn(storage, options), true);
  const sent = calls.length;
  await repeatWithdrawn(storage, options);
  assert.equal(calls.length, sent, 'confirmed: not told again');
});

test('the site\'s record is read back: a yes it holds counts here (another computer), one it no longer holds does not', async () => {
  const {storage, options, answers} = rig();
  answers.GET = site({agreed: true, agreedAt: AT});
  assert.deepEqual(await consentState(storage, options), {open: true, agreed: true});
  answers.GET = site();
  assert.deepEqual(await consentState(storage, options), {open: true, agreed: false});
});

test('what Settings shows: the site\'s own date, also of a yes to older words; without an answer what this computer knows; an unconfirmed take-back until the site confirms', async () => {
  const {storage, options, answers} = rig({GET: site({open: false, version: 0, agreed: false, agreedAt: AT})});
  assert.deepEqual(await held(storage, options), {at: AT, owed: false});
  await give(storage, options);
  answers.GET = 'offline';
  assert.deepEqual(await held(storage, options), {at: AT, owed: false});
  answers.DELETE = {status: 503, error: 'later'};
  assert.equal((await withdraw(storage, options)).ok, false);
  assert.deepEqual(await held(storage, options), {at: '', owed: true, unknown: true});
  answers.DELETE = {ok: true};
  assert.deepEqual(await held(storage, options), {at: '', owed: false}, 'told again, and confirmed');
  process.env.JOBADABRA_SERVER_STORE = '0';
  assert.equal(await held(storage, options), null);
});

test('taken back, then agreed again: each phone is asked again, for the site deleted its "Allow" with the copy; the copy\'s own question is not', async () => {
  const {storage, options} = rig({DELETE: {ok: true}}), due = () => askDue(storage, [{id: 'p1'}], {state: async () => ({open: true, agreed: agreed(storage)})});
  await give(storage, options);
  shown(storage, {question: 'copy'}); shown(storage, {question: 'phone', id: 'p1'});
  assert.equal(await due(), null);
  assert.deepEqual([await withdraw(storage, options), await due()], [{ok: true}, null]);
  await give(storage, options);
  assert.deepEqual(await due(), {question: 'phone', id: 'p1'});
});

// Second reading of #5549 (31 Dec 2026): a new copy agreed to while a delete was owed would have been taken by it, unasked.
test('while a delete is owed no yes is offered or taken, whatever the site says; the card says "not deleted yet" only to someone who had a copy', async () => {
  const {storage, calls, options} = rig({GET: site({agreed: true, agreedAt: AT})});
  storage.saveSettings({hostedSearch: {deleteOwed: true}, storeConsent: {yes: {version: WORDS_VERSION, at: AT}}});
  assert.deepEqual([agreed(storage), await consentState(storage, options), (await give(storage, options)).ok], [false, {open: false, agreed: false}, false]);
  assert.ok(!calls.some(call => call.startsWith('PUT')), 'the site is not asked to keep one');
  assert.equal((await held(storage, options)).owed, true);
  const never = rig();
  never.storage.saveSettings({hostedSearch: {deleteOwed: true}});
  erasedHere(never.storage, {ok: false});
  assert.deepEqual(await held(never.storage, never.options), {at: '', owed: false});
});

test('while nobody can say which account this computer is on, nothing is sent or deleted; afterwards it goes on as before', async () => {
  const {storage, calls, options} = rig();
  const mine = {storeConsent: {yes: {version: WORDS_VERSION, at: AT}, owed: 0}};
  storage.saveSettings(mine);
  began(storage, 'other@example.com');
  assert.deepEqual([agreed(storage), copyKept(storage), (await give(storage, options)).ok], [false, false, false]);
  assert.equal((await withdraw(storage, options)).ok, false);
  assert.ok(storage.settings().storeConsent.owed, 'taken back here, and owed');
  assert.deepEqual(calls.filter(line => !line.startsWith('GET')), []);
  settled(storage);
  assert.equal(await repeatWithdrawn(storage, options), true);
  assert.equal(calls.filter(line => line.startsWith('DELETE')).length, 1, 'nothing moved: told now');
});

test('on another account: the old account\'s yes and its unconfirmed withdrawal never reach the new one', async () => {
  for (const was of [{yes: {version: WORDS_VERSION, at: AT}, owed: 0}, {yes: null, owed: 5}]) {
    const {storage, calls, options} = rig();
    storage.saveSettings({storeConsent: was, storeId: 's-1', storeCopiedAt: AT, storeAsked: {phones: ['p1']}});
    moved(storage);
    assert.deepEqual([agreed(storage), copyKept(storage), storage.settings().storeId, storage.settings().storeCopiedAt, storage.settings().storeAsked], [false, false, null, null, null]);
    assert.equal((await withdraw(storage, options)).ok, false, 'pressed on the card drawn before the move');
    erasedHere(storage, {ok: false, stored: true});
    await repeatWithdrawn(storage, options);
    assert.deepEqual(calls, []);
    seen(storage);
    assert.equal((await give(storage, options)).ok, true);
    assert.equal(agreed(storage), true, 'a new yes is for this account');
  }
});

test('a delete asked for while the move was open is said to be undone afterwards, for 14 days also over a move to a third account', async () => {
  for (const ask of [async w => { await withdraw(w.storage, w.options); }, async w => { w.storage.saveSettings({hostedSearch: {deleteOwed: true}}); }, null]) {
    const w = rig();
    w.storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: AT}, owed: 0}});
    began(w.storage, 'b@example.com');
    await ask?.(w);
    assert.equal(await settle(w.storage, async () => ({ok: true, email: 'b@example.com'})), 'moved');
    assert.equal(notDeletedThere(w.storage), !!ask);
    assert.equal(notDeletedThere(w.storage, Date.now() + 15 * 86400000), false);   // clock: relative the code under test compares it with its own now
    moved(w.storage);
    assert.equal(notDeletedThere(w.storage), !!ask);
  }
});

test('a take-back left undone at the old account is owed again once this computer is back there: no copying goes on, and the site is told', async () => {
  const {storage, calls, options} = rig();
  storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: AT}, owed: 0}});
  began(storage, 'b@example.com', 'a@example.com');
  await withdraw(storage, options);
  moved(storage);
  assert.equal(storage.settings().storeConsent, null, 'nothing of it on the other account');
  began(storage, 'a@example.com', 'b@example.com');
  moved(storage);
  assert.deepEqual([agreed(storage), copyKept(storage)], [false, false]);
  assert.equal(await repeatWithdrawn(storage, options), true);
  assert.equal(calls.filter(line => line.startsWith('DELETE')).length, 1);
});

test('back at the old account the undone take-back goes once: a yes given again there survives a later move away and back', async () => {
  for (const choose of [give, null]) {
    const {storage, calls, options} = rig(), go = (to, from) => { began(storage, to, from); moved(storage); seen(storage); };
    storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: AT}, owed: 0}});
    began(storage, 'b@example.com', 'a@example.com');
    await withdraw(storage, options);
    moved(storage); seen(storage);
    go('a@example.com', 'b@example.com');
    if (!choose) {   // moved on before it was told: still owed the next time
      go('b@example.com', 'a@example.com'); go('a@example.com', 'b@example.com');
      assert.ok(storage.settings().storeConsent.owed);
      continue;
    }
    assert.equal(await repeatWithdrawn(storage, options), true);
    assert.equal((await give(storage, options)).ok, true);
    assert.equal(storage.settings().accountLeft, null, 'the new yes ends the old matter');
    const told = calls.filter(line => line.startsWith('DELETE')).length;
    go('b@example.com', 'a@example.com'); go('a@example.com', 'b@example.com');
    await consentState(storage, options);
    assert.equal(calls.filter(line => line.startsWith('DELETE')).length, told, 'the new copy is not deleted');
  }
});

test('turning Always on on again at the old account ends the note about the delete left undone there, not elsewhere', async () => {
  for (const back of [true, false]) {
    const {storage, options} = rig();
    storage.saveSettings({accountLeft: {at: new Date().toISOString(), email: 'a@example.com', back}});   // clock: relative the code under test compares it with its own now
    assert.equal((await turnOn(storage, {email: 'a@example.com'}, options)).ok, true);
    assert.equal(!storage.settings().accountLeft, back);
  }
});

test('new words: nothing counts as agreed, and the copy made under the older ones is still known', async () => {
  const {storage, options} = rig({GET: site({agreed: false, agreedAt: AT})});
  assert.deepEqual(await consentState(storage, options), {open: true, agreed: false});
  assert.deepEqual([agreed(storage), copyKept(storage)], [false, true]);
});

test('the phones that were allowed go with the copy, the ones asked and the ones that read', () => {
  const {storage} = rig();
  storage.saveSettings({storeAsked: {copy: true, phones: ['1:p1'], reads: ['p1'], no: ['p2']}});
  forgetPhones(storage);
  assert.deepEqual(storage.settings().storeAsked, {copy: true, phones: [], reads: [], waiting: [], no: []});
});

test('the time of the last copy ends with that copy, wherever it was deleted, and stays through a yes to changed words', async () => {
  const LATER = '2027-01-01T10:00:00.000Z', old = {storeCopiedAt: AT, storeStopped: 'taken', storeConsent: {yes: {version: WORDS_VERSION, at: AT}}}, left = storage => [storage.settings().storeCopiedAt, storage.settings().storeStopped];
  for (const [name, answers, act] of [['always on off', {}, storage => erasedHere(storage, {ok: true})], ['taken back', {}, withdraw], ['deleted on another computer', {GET: site()}, consentState], ['agreed again on another computer', {GET: site({agreed: true, agreedAt: LATER})}, consentState]]) {
    const {storage, options} = rig(answers);
    storage.saveSettings(old);
    await act(storage, options);
    assert.deepEqual(left(storage), [null, null], name);
  }
  for (const [name, answers, yes, act] of [['the same yes', {GET: site({agreed: true, agreedAt: AT})}, WORDS_VERSION, consentState], ['changed words', {}, WORDS_VERSION - 1, give]]) {
    const {storage, options} = rig(answers);
    storage.saveSettings({...old, storeConsent: {yes: {version: yes, at: AT}}});
    await act(storage, options);
    assert.deepEqual(left(storage), [AT, 'taken'], name);
  }
});

test('a copy deleted on another computer takes each phone\'s Allow with it; a yes to older words keeps the copy and the Allow', async () => {
  const phones = {phones: ['1:p1'], reads: ['p1']}, LATER = '2027-01-01T10:00:00.000Z';
  for (const [name, theirs, left] of [['the same yes', {agreed: true, agreedAt: AT}, ['p1']], ['deleted, agreed to again', {agreed: true, agreedAt: LATER}, []], ['deleted', {}, []], ['older words', {agreedAt: AT}, ['p1']]]) {
    const {storage, options} = rig({GET: site(theirs)});
    storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: AT}}, storeAsked: phones});
    await consentState(storage, options);
    assert.deepEqual(storage.settings().storeAsked.reads, left, name);
  }
});

// Second reading of #5532 (1 Jan 2027): a new yes cleared an unsent "Delete our copy", so the old copy and each phone's Allow in it stayed, while the list of phones said "off".
test('a new yes waits for the delete still owed: it goes first, and while it cannot the yes is refused', async () => {
  const {storage, calls, options, answers} = rig({DELETE: {status: 503, error: 'busy'}});
  storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION, at: AT}, owed: 0}});
  await withdraw(storage, options);
  assert.deepEqual(await give(storage, options), {ok: false, error: 'not available'});
  assert.ok(storage.settings().storeConsent.owed && !calls.some(call => call.startsWith('PUT')), 'still owed, and no yes told to the site');
  delete answers.DELETE;
  calls.length = 0;
  assert.deepEqual(await give(storage, options), {ok: true});
  assert.deepEqual(calls.map(call => call.split(' ')[0]), ['DELETE', 'PUT', 'GET']);
});

test('a yes with no time on it gets no account: two such yeses could not be told apart', async () => {
  const {storage, calls, options} = rig({GET: site({agreed: true, agreedAt: ''})});
  await consentState(storage, options);
  assert.equal(calls.some(call => call.includes('/api/account/email')), false);
});

test("a computer with no yes of its own takes the account's, in these words only; no answer is 'silent', and switched off asks nothing", async () => {
  const could = answers => { const made = rig(answers); made.storage.saveSettings({storeConsent: {known: true}}); return made; };   // an account our site once offered the store to
  const theirs = could({GET: site({agreed: true, agreedAt: AT})});
  assert.equal(await accountYes(theirs.storage, theirs.options), 'yes');
  assert.equal(agreed(theirs.storage), true);
  for (const answer of [site(), site({agreed: true, version: WORDS_VERSION - 1}), site({agreed: true, open: false}), {status: 404, error: 'no'}]) {
    const {storage, options} = could({GET: answer});
    assert.equal(await accountYes(storage, options), 'no', JSON.stringify(answer));
    assert.equal(agreed(storage), false);
  }
  for (const answer of ['offline', {status: 503, error: 'later'}, {status: 429, error: 'slow down'}]) {
    const {storage, options} = could({GET: answer});
    assert.equal(await accountYes(storage, options), 'silent', JSON.stringify(answer));
  }
  for (const status of [401, 403]) {   // this computer is refused: that says nothing about the copy
    const refused = could({GET: {status, error: 'unauthorized'}});
    assert.equal(await accountYes(refused.storage, refused.options), 'refused', String(status));
  }
  const back = rig(); back.storage.saveSettings({storeConsent: {yes: null, owed: 5}});
  assert.equal(await accountYes(back.storage, back.options), 'no');
  const stranger = rig({GET: 'offline'});   // never a yes, never offered: not asked, so nothing of theirs waits
  assert.equal(await accountYes(stranger.storage, stranger.options), 'no');
  process.env.JOBADABRA_SERVER_STORE = '0';
  const off = could();
  assert.equal(await accountYes(off.storage, off.options), 'no');
  assert.deepEqual([...back.calls, ...stranger.calls, ...off.calls], []);
});

test('what makes an account one to ask about is kept: our site offering the store, or a yes, also one since taken back; a closed store marks nobody', async () => {
  const closed = rig({GET: site({open: false})});
  await consentState(closed.storage, closed.options);
  assert.equal(closed.storage.settings().storeConsent?.known, undefined);
  for (const prepare of [r => consentState(r.storage, r.options), async r => { await give(r.storage, r.options); await withdraw(r.storage, r.options); }]) {
    const r = rig({DELETE: {ok: true}});
    await prepare(r);
    r.answers.GET = 'offline';
    assert.equal(await accountYes(r.storage, r.options), 'silent');
  }
});

// Why (1 Jan 2027, Server applying's reading): 'yes' while this computer cannot use the copy let an automatic Send go unnamed, so their other computer could send it too.
test("with a yes kept and the copy closed for now (a delete owed, or the account not settled), the Send is told to wait: 'silent', never 'yes'", async () => {
  const yes = {storeConsent: {yes: {version: WORDS_VERSION, at: AT}, owed: 0}};
  for (const close of [storage => storage.saveSettings({hostedSearch: {ask: {owed: true}}}), storage => began(storage, 'other@example.com')]) {
    const {storage, options} = rig({GET: site({agreed: true, agreedAt: AT})});
    storage.saveSettings(yes);
    close(storage);
    assert.equal(await accountYes(storage, options), 'silent');
    const fresh = rig({GET: site({agreed: true, agreedAt: AT})});   // the account's yes learned only now
    fresh.storage.saveSettings({storeConsent: {known: true}});
    close(fresh.storage);
    assert.equal(await accountYes(fresh.storage, fresh.options), 'silent');
  }
});

test('a yes read right before a Send keeps whose copy it is, and a yes given at another time does not take that name', async () => {
  for (const [at, account] of [[AT, 'alex@example.test'], ['2027-01-01T08:00:00.000Z', undefined]]) {
    const made = rig({GET: site({agreed: true, agreedAt: at})});
    made.storage.saveSettings({storeConsent: {yes: {version: WORDS_VERSION - 1, at: AT, account: 'alex@example.test'}, known: true}});
    assert.equal(await accountYes(made.storage, made.options), 'yes');
    assert.equal(made.storage.settings().storeConsent.yes.account, account, at);
  }
});

// Why (1 Jan 2027): with the site silent, a delete that may take the copy asks only where this computer has reason to think there is one (renderer/pages/store-kept.js mayGo); nobody else reads that a copy goes.
const SILENT = ['offline', 'hangs', {status: 401, ok: false}, {status: 429, ok: false}, {status: 503, ok: false}];
/** As `rig`, with a site that can also hang until the caller gives up. */
function quiet(answers) {
  const made = rig(answers), fetch = made.options.fetcher;
  made.options = {wait: 20, fetcher: (url, init) => (made.answers[init.method] === 'hangs' ? new Promise((_, no) => {
    const open = setInterval(() => {}, 1000);   // a request on its way keeps the process alive; the deadline's own timer does not
    init.signal.addEventListener('abort', () => { clearInterval(open); no(init.signal.reason); });
  }) : fetch(url, init))};
  return made;
}

test('held, never heard of a copy: a silent site is "none", as before there was a copy', async () => {
  for (const GET of SILENT) {
    const {storage, options, answers} = quiet({GET: site()});
    await consentState(storage, options);   // the store is open to this account, and no yes was ever given
    answers.GET = GET;
    assert.deepEqual(await held(storage, options), {at: '', owed: false}, JSON.stringify(GET));
  }
});

test('held, knew of a copy: a silent site leaves it unknown; an answer that shows none, a confirmed delete, and another account forget it', async () => {
  for (const GET of SILENT) {
    const {storage, options, answers} = quiet({GET: site({open: false, agreedAt: AT})});   // a yes given on another computer: this one keeps none
    assert.deepEqual(await held(storage, options), {at: AT, owed: false});
    answers.GET = GET;
    assert.deepEqual(await held(storage, options), {at: '', owed: false, unknown: true}, JSON.stringify(GET));
  }
  const {storage, options, answers} = quiet({GET: site({agreedAt: AT})});
  await held(storage, options);
  Object.assign(answers, {GET: site()});
  await held(storage, options);
  answers.GET = 'offline';
  assert.deepEqual(await held(storage, options), {at: '', owed: false}, 'the last answer showed none');
  answers.GET = site({agreed: true, agreedAt: AT});
  await consentState(storage, options);
  await withdraw(storage, options);
  answers.GET = 'offline';
  assert.deepEqual(await held(storage, options), {at: '', owed: false}, 'the site confirmed the delete');
  await give(storage, options);
  moved(storage);
  assert.deepEqual(await held(storage, options), {at: '', owed: false}, 'another account');
});

// Why (1 Jan 2027, Backup's probe): a proxy's page with 200 read as "no copy", so a delete went on unasked for someone who has one, and what this computer remembered was forgotten.
test('held: a 200 that is not our site\'s answer is no answer, not "no copy"', async () => {
  const NOT_OURS = {ok: true};
  const {storage, options, answers} = quiet({GET: NOT_OURS});
  assert.deepEqual(await held(storage, options), {at: '', owed: false}, 'never heard of a copy');
  answers.GET = site({agreedAt: AT});
  await held(storage, options);
  answers.GET = NOT_OURS;
  await consentState(storage, options);
  assert.deepEqual(await held(storage, options), {at: '', owed: false, unknown: true}, 'knew of one, and still does');
  answers.GET = site({agreed: true, agreedAt: AT});
  await consentState(storage, options);
  answers.GET = NOT_OURS;
  assert.deepEqual(await held(storage, options), {at: AT, owed: false}, 'its own yes');
});

test('a yes that everything goes covers the copy too; a yes to the copy never covers everything, and the site says when it takes the bigger one', async () => {
  const {storage, calls, options, answers} = rig({GET: site({agreed: true, agreedAt: AT})});
  assert.deepEqual([(await consentState(storage, options)).whole, agreed(storage), agreedWhole(storage)], [undefined, true, false]);
  answers.GET = site({agreed: true, agreedAt: AT, whole: WHOLE_WORDS});
  assert.deepEqual([(await consentState(storage, options)).whole, agreedWhole(storage)], [true, false]);
  assert.equal((await give(storage, {...options, version: WHOLE_WORDS})).ok, true);
  assert.match(calls.find(each => each.startsWith('PUT')), new RegExp(`"version":${WHOLE_WORDS}`));
  assert.deepEqual([agreed(storage), agreedWhole(storage)], [true, true]);
  answers.GET = site({agreed: true, agreedVersion: WHOLE_WORDS, agreedAt: AT, whole: WHOLE_WORDS}); await consentState(storage, options);
  assert.equal(agreedWhole(storage), true);
  answers.GET = site({whole: WHOLE_WORDS}); await consentState(storage, options);   // taken back on another computer
  assert.deepEqual([agreed(storage), agreedWhole(storage)], [false, false]);
});
