// Apply readiness (R1): the one step that drafts a kit when missing, then takes the stored form check or reads the form once, and stores what is worth keeping on the job's record.
// Fake store call and fake browser: nothing touches the person's data or a real browser.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {MAX_CHARS, createReadiness, isFresh, pack, rowCheck, storable, unpack} from '../../../lib/apply-readiness.js';
import {createPendingMatch, pendingCheck} from '../../../lib/pending-match.js';
import {prepared} from '../../../lib/scheduled-apply.js';
import {modeOfRead} from '../../../renderer/apply-triage-mode.js';

const JOB = {url: 'https://jobs.example/a', code: 'ab12', title: 'SRE', kit: false, posted_at: '2026-11-01'};
const SIMPLE = {eligible: true, captcha: false, login: false, accountCreation: false, allFactsSaved: true, simple: true, why: 'a simple form', questions: ['Notice period', 'Phone']};
const NOW = new Date('2026-11-07T10:00:00Z');

function make({record = {id: 'r1', apply_readiness: ''}, read = SIMPLE, cannotRead = () => '', underWay, onStored, clock = () => NOW, match = async asked => Object.fromEntries(asked.map(item => [item.url, {missing: [], unjudged: 0}]))} = {}) {
  const calls = {kit: [], read: 0, store: []};
  let settings = {};
  const storage = {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }};
  const readiness = createReadiness({storage, clock,
    prepareKit: async (code, name) => { calls.kit.push([code, name]); return {ok: true}; },
    readForm: async () => { calls.read += 1; return read; }, match, compare: match, cannotRead, underWay, onStored,
    call: async (_, entity, method, kwargs) => { calls.store.push([entity, method, kwargs]); if (method === 'get') return record; record = {...record, ...kwargs.fields}; return record; }});
  return {readiness, calls, storage, record: () => record};
}

test('pack and unpack round trip; a text that is not ours is null; another posting is not fresh', () => {
  const text = pack({...SIMPLE, match: {missing: [{kind: 'detail', label: 'Phone'}], unjudged: 0}}, {posted: '2026-11-01', now: NOW});
  const entry = unpack(text);
  assert.deepEqual(entry.read.match.missing, [{kind: 'detail', label: 'Phone'}]);
  assert.equal(isFresh(entry, JOB), true);
  assert.equal(isFresh(entry, {...JOB, posted_at: '2026-11-05'}), false, 'a reposted posting is read again');
  for (const bad of ['', 'x', '{"v":99,"read":{}}', null]) assert.equal(unpack(bad), null);
});

test('stored consent readiness follows the current setting in the drawer and list without another form read', async () => {
  const label = 'Contact me to arrange an interview', job = {...JOB, kit: true};
  const read = {...SIMPLE, questions: [label], consentControls: [0]};
  const {readiness, calls, storage, record} = make({read, match: async () => ({[job.url]: {missing: [], unjudged: 0, unnamed: 0, consents: [{label, ordinary: true, control: 'tick'}]}})});
  await readiness.checkOne(job);
  const text = record().apply_readiness;
  for (const enabled of [true, false, true]) {
    storage.saveSettings({acceptConsents: enabled});
    const listed = rowCheck({...job, apply_readiness: text}, {acceptConsents: enabled});
    const stored = await readiness.storedCheck(job);
    assert.deepEqual(listed.match, stored.match);
    assert.equal(modeOfRead(stored).mode, enabled ? 'auto' : 'fill');
    assert.deepEqual(stored.match.missing.map(item => item.label), enabled ? [] : [label]);
  }
  assert.equal(calls.read, 1);
  assert.equal(record().apply_readiness, text);
  assert.equal(rowCheck({...job, apply_readiness: JSON.stringify({v: 2, posted: job.posted_at, read: {...read, match: {missing: [], unjudged: 0}}})}), null);
});

// Guard: safety — Apply for me must never send a job whose stored check was cleared under settings that no longer hold (Codex on #5072, 21 Dec 2026).
test('settings flipped after the check change what Apply for me takes, with no new check', async () => {
  const when = new Date('2026-12-21T08:00:00Z').toISOString(), AUTO = {mode: 'auto', chosenAt: when, autoConfirmedAt: when}, job = {...JOB, kit: true, tailored: true, letter: true, status: 'unreviewed', stage: 'Kit ready', fit: 80, company: 'Example'};
  const read = {...SIMPLE, questions: ['Contact me', 'Terms menu'], picks: ['Terms menu'], consentControls: [0, 1]}, facts = [{label: 'Contact me', ordinary: true, control: 'tick'}, {label: 'Terms menu', ordinary: true, control: 'choice'}];
  const {readiness, calls, storage, record} = make({read, match: async () => ({[job.url]: {missing: [], unjudged: 0, consents: facts}})});
  await readiness.checkOne(job);
  const text = record().apply_readiness, sessions = {list: () => [], byUrl: () => null};
  const takes = async settings => { storage.saveSettings({schedule: {apply: 1}, apply: AUTO, acceptConsents: true, clickDropdowns: true, ...settings}); return (await prepared(storage, 'apply', [job], {sessions, readiness})).length; };
  assert.equal(await takes({}), 1);
  assert.equal(await takes({clickDropdowns: false}), 0, 'drop-downs turned off after the check: the menu is not clicked, so the person is needed');
  assert.equal(await takes({acceptConsents: false}), 0, 'Consent boxes turned off after the check');
  assert.equal(await takes({}), 1, 'both back on: taken again');
  assert.equal(calls.read, 1);
  assert.equal(record().apply_readiness, text, 'the stored check never changed');
});

test('a fresh check and a fresh batch match show an owner-only consent as a blocker at once, before anything is stored (#5072)', async () => {
  const label = 'I acknowledge the privacy policy', job = {...JOB, kit: true};
  const match = async () => ({[job.url]: {missing: [], unjudged: 0, unnamed: 0, consents: [{label, ordinary: false, control: 'choice'}]}});
  const {readiness} = make({read: {...SIMPLE, questions: [label]}, match}), done = await readiness.checkOne(job);
  assert.deepEqual([done.check.match.missing.map(item => item.label), modeOfRead(done.check).mode], [[label], 'fill']);
  assert.deepEqual((await readiness.settle([{url: job.url, questions: [label]}]))[job.url].missing.map(item => item.label), [label]);
});

test('a consent the settings leave blocked is compared with the saved answers again, and a saved answer clears it (#5072)', async () => {
  const label = 'Contact me to arrange an interview', job = {...JOB, kit: true};
  let saved = false;
  const answer = async () => ({[job.url]: {missing: [], unjudged: 0, unnamed: 0, ...(saved ? {} : {consents: [{label, ordinary: true, control: 'tick'}]})}});
  const {readiness, storage} = make({read: {...SIMPLE, questions: [label], consentControls: [0]}, match: answer});
  await readiness.checkOne(job);
  storage.saveSettings({acceptConsents: false});
  assert.deepEqual((await readiness.storedCheck(job)).match.missing.map(item => item.label), [label], 'blocked by the setting');
  saved = true;
  assert.deepEqual((await readiness.storedCheck(job)).match.missing, [], 'the saved answer cleared it, with Consent boxes still off');
});

test('a compact check keeps consent evidence and hard blockers even when its source questions do not fit', async () => {
  const label = 'Contact me about this application', manual = 'Signature', job = {...JOB, kit: true};
  const text = pack({...SIMPLE, questions: [label, ...Array.from({length: 29}, (_, at) => `Question ${at} ${'x'.repeat(110)}`)], consentControls: [0],
    match: {missing: [{kind: 'answer', label: manual, formOnly: true}], unjudged: 0, consents: [{label, ordinary: true, control: 'tick'}]}}, {posted: job.posted_at, now: NOW});
  assert.equal(unpack(text).read.questions, undefined);
  const {readiness, calls, storage} = make({record: {id: 'r1', apply_readiness: text}, match: async () => assert.fail('no rematch without the source questions')});
  for (const enabled of [true, false]) {
    storage.saveSettings({acceptConsents: enabled});
    const read = await readiness.storedCheck(job);
    assert.deepEqual(read?.match?.missing.map(item => item.label), enabled ? [manual] : [manual, label]);
  }
  assert.equal(calls.read, 0);
  await readiness.applyReadiness(job, {form: true});
  assert.equal(calls.read, 1, 'an explicit form check can replace the compact snapshot');
});

test('a form checked before its menus were read is checked again; an older check with another answer still holds; which questions are choices is kept', async () => {
  const old = read => JSON.stringify({v: 1, at: '2026-11-07T10:00:00Z', posted: '2026-11-01', read});
  assert.equal(unpack(old({...SIMPLE, match: {missing: [], unjudged: 0}})), null);
  assert.equal(unpack(old({simple: false, why: 'account'})).read.why, 'account');
  const asked = [], {readiness} = make({read: {...SIMPLE, picks: [0]}, match: async given => { asked.push(...given); return Object.fromEntries(given.map(item => [item.url, {missing: [{kind: 'detail', label: 'Phone'}], unjudged: 0}])); }});
  await readiness.checkOne(JOB);
  await readiness.storedCheck(JOB);
  assert.deepEqual(asked.map(item => item.picks), [[0], [0]], 'the first match and the one from the stored check');
});

test('a stored check stays under the Notion text limit: questions go first, then the match is cut', () => {
  const long = Array.from({length: 30}, (_, index) => `A required question number ${index} that is quite long ${'x'.repeat(60)}`);
  const text = pack({...SIMPLE, questions: long, match: {missing: long.map(label => ({kind: 'answer', label})), unjudged: 0}}, {now: NOW});
  assert.ok(text.length > 0 && text.length <= MAX_CHARS, `${text.length}`);
  assert.equal(unpack(text).read.questions, undefined);
});

test('unreadable reads and unmatched simple forms are never stored', () => {
  assert.equal(storable({unreadable: true, why: 'timeout'}), false);
  assert.equal(storable({unreadable: true, why: 'unreadable', opened: false}), false);
  assert.equal(storable(null), false);
  assert.equal(storable(SIMPLE), false, 'questions not matched yet');
  assert.equal(storable({...SIMPLE, match: {missing: [], unjudged: 0}}), true);
  assert.equal(storable({...SIMPLE, questions: []}), true);
  assert.equal(storable({simple: false, captcha: true}), true);
});

test('a job without a kit gets one, and a fresh read is waiting for the check\'s one match', async () => {
  const {readiness, calls} = make();
  const done = await readiness.applyReadiness(JOB);
  assert.deepEqual(calls.kit, [['ab12', 'SRE']]);
  assert.equal(done.stored, false);
  assert.equal(calls.store.some(([, method]) => method === 'update'), false, 'a simple form is stored after its match, not before');
});

test('the match settles the waiting form and stores it with its match; the next check takes it from the store', async () => {
  const {readiness, calls, record} = make({match: async asked => Object.fromEntries(asked.map(item => [item.url, {missing: [{kind: 'detail', label: 'Phone'}], unjudged: 0}]))});
  await readiness.applyReadiness({...JOB, kit: true});
  const found = await readiness.settle([{url: JOB.url, questions: SIMPLE.questions}]);
  assert.equal(found[JOB.url].missing[0].label, 'Phone');
  assert.ok(unpack(record().apply_readiness));
  const again = await readiness.applyReadiness({...JOB, kit: true});
  assert.deepEqual([again.stored, calls.read, again.check.match.missing[0].label], [true, 1, 'Phone']);
  assert.deepEqual(calls.kit, [], 'a job with a kit drafts none');
});

test('a form that is not simple is stored at once; a reposted posting reads again', async () => {
  const {readiness, calls} = make({read: {simple: false, captcha: true, eligible: true}});
  await readiness.applyReadiness({...JOB, kit: true});
  assert.equal((await readiness.applyReadiness({...JOB, kit: true})).stored, true);
  await readiness.applyReadiness({...JOB, kit: true, posted_at: '2026-11-06'});
  assert.equal(calls.read, 2);
});

test('an unreadable read is returned and stored nowhere; a failed match stores nothing', async () => {
  const unreadable = make({read: {unreadable: true, why: 'timeout'}});
  assert.equal((await unreadable.readiness.applyReadiness({...JOB, kit: true})).check.unreadable, true);
  assert.equal(unreadable.calls.store.some(([, method]) => method === 'update'), false);
  const failing = make({match: async () => { throw new Error('ai busy'); }});
  await failing.readiness.applyReadiness({...JOB, kit: true});
  assert.deepEqual(await failing.readiness.settle([{url: JOB.url, questions: SIMPLE.questions}]), {});
  assert.equal(failing.calls.store.some(([, method]) => method === 'update'), false);
});

test('no Applications row yet: nothing is stored and nothing throws', async () => {
  const {readiness, calls} = make({record: null, read: {simple: false}});
  await readiness.applyReadiness({...JOB, kit: true});
  assert.equal(calls.store.some(([, method]) => method === 'update'), false);
});

test('a match with an unjudged question is not stored: the next check asks again instead of freezing "answers not checked"', async () => {
  assert.equal(storable({...SIMPLE, match: {missing: [], unjudged: 2}}), false);
  const {readiness, calls} = make({match: async asked => Object.fromEntries(asked.map(item => [item.url, {missing: [], unjudged: 1}]))});
  await readiness.applyReadiness({...JOB, kit: true});
  await readiness.settle([{url: JOB.url, questions: SIMPLE.questions}]);
  assert.equal(calls.store.some(([, method]) => method === 'update'), false);
});

test('a stored form that needed details is matched again from its questions, so saving the detail clears it', async () => {
  let answer = {missing: [{kind: 'detail', label: 'Phone'}], unjudged: 0};
  const {readiness, calls} = make({match: async asked => Object.fromEntries(asked.map(item => [item.url, answer]))});
  await readiness.applyReadiness({...JOB, kit: true});
  await readiness.settle([{url: JOB.url, questions: SIMPLE.questions}]);
  answer = {missing: [], unjudged: 0};   // the person saved the phone number
  const again = await readiness.storedCheck({...JOB, kit: true});
  assert.deepEqual(again.match.missing, []);
  assert.equal(calls.read, 1, 'the form was not read again');
  assert.equal((await readiness.storedCheck({...JOB, kit: true})).match.missing.length, 0, 'and the new match is what is stored');
});

test('a Stop while the kit drafts ends the check before the browser opens; a kit that failed still reads the form', async () => {
  let release;
  const calls = {read: 0};
  const slow = createReadiness({storage: {}, prepareKit: () => new Promise(done => { release = () => done({ok: true}); }), readForm: async () => { calls.read += 1; return SIMPLE; },
    call: async () => ({id: 'r1', apply_readiness: ''})});
  const pending = slow.applyReadiness(JOB);
  await new Promise(setImmediate); slow.cancel();   // the record is read first (a sent job drafts nothing), then the kit
  release();
  assert.deepEqual([(await pending).check, (await pending).cancelled], [null, true]);
  assert.equal(calls.read, 0);
  const failed = createReadiness({storage: {}, prepareKit: async () => ({ok: false, error: 'no posting'}), readForm: async () => { calls.read += 1; return SIMPLE; }, call: async () => null});
  const done = await failed.applyReadiness(JOB);
  assert.deepEqual([done.kit.ok, done.check.simple, calls.read], [false, true, 1], 'a kit that failed still lets the form be read (red main after #3573)');
  const gated = createReadiness({storage: {}, prepareKit: async () => ({ok: false, refused: true, needsNotion: true}), readForm: async () => { calls.read += 1; return SIMPLE; }, call: async () => null});
  assert.equal((await gated.applyReadiness(JOB)).check, null);
  assert.equal(calls.read, 1, 'a gate (Notion, allowance, no AI) opens no browser (Gitar on #3578)');
  let stop;
  const held = createReadiness({storage: {}, prepareKit: async () => ({ok: false, stopped: true, error: 'no posting'}), readForm: () => new Promise(done => { stop = () => done(null); }), call: async () => null});
  const cut = held.applyReadiness(JOB);
  await new Promise(setImmediate);
  held.cancel(); stop();
  assert.equal((await cut).cancelled, true, 'a Stop during the read of a job whose kit failed is a Stop, not "Couldn\'t read"');
});

test('the Jobs page shows why a kit could not be drafted, passes the Notion gate up, and marks a drafted kit', async () => {
  const {readThroughStep} = await import('../../../renderer/apply-readiness-read.js');
  const via = done => ({applyReadiness: async () => done});
  assert.deepEqual(await readThroughStep(via({kit: {ok: false, error: 'needs AI'}, check: null}), JOB), {unreadable: true, why: 'kit'});
  assert.deepEqual(await readThroughStep(via({kit: {ok: false, needsNotion: true, reason: 'connect Notion'}}), JOB), {unreadable: true, why: 'kit'});
  assert.equal(await readThroughStep(via({kit: {ok: false, error: 'no posting'}, check: null, cancelled: true}), JOB), null, 'a Stop leaves the job Not checked (review of #3578)');
  const {chipOf} = await import('../../../renderer/apply-triage-pick.js');
  const {t} = await import('../../../i18n/index.js');
  assert.equal(chipOf({unreadable: true, why: 'kit'}).detail, t('helperTail.triageKit'), 'the chip says the kit could not be prepared, not that the page did not load');
  assert.deepEqual(await readThroughStep(via({kit: {ok: false, error: 'no posting'}, check: SIMPLE, stored: false}), {...JOB}), {...SIMPLE, stored: false}, 'a read made despite the kit shows the read');
  const job = {...JOB};
  assert.deepEqual(await readThroughStep(via({kit: {ok: true}, check: SIMPLE, stored: true}), job), {...SIMPLE, stored: true});
  assert.equal(job.kit, true, 'the next check does not draft it again');
  assert.equal(await readThroughStep(via({kit: {ok: true}, check: null}), {...JOB, code: ''}), null);
});
test('a kit draft is its own step: the window hears "drafting" before the draft starts, and nothing when the job has a kit', async () => {
  // Why (14 Nov 2026, #4325, owner: "40s just to get ready?"): the 41 s kit draft read as "Getting ready"; it is now named, with its own seconds.
  const heard = [];
  let drafts = 0;
  const readiness = createReadiness({storage: {}, call: async () => null, readForm: async () => null, onStep: step => heard.push({...step, drafted: drafts}),
    prepareKit: async () => { drafts += 1; return {ok: true}; }});
  await readiness.applyReadiness({url: 'https://jobs.example.test/k', code: 'k1'});
  await readiness.applyReadiness({url: 'https://jobs.example.test/h', code: 'h1', kit: true});
  assert.deepEqual(heard, [{url: 'https://jobs.example.test/k', step: 'drafting', drafted: 0}]);
});

test('a job checked alone is matched and stored in one step; the next check takes it from the store', async () => {
  const {readiness, calls} = make();
  const done = await readiness.checkOne(JOB);
  assert.deepEqual(done.check.match, {missing: [], unjudged: 0});
  assert.equal(calls.store.filter(([, method]) => method === 'update').length, 1);
  const again = await readiness.checkOne(JOB);
  assert.equal(again.stored, true);
  assert.equal(calls.read, 1, 'one form read in all');
});

test('a job checked alone leaves another check\'s waiting form for its own match', async () => {
  const {readiness, calls} = make(), other = {...JOB, url: 'https://jobs.example/b'};
  await readiness.applyReadiness(other);
  await readiness.checkOne(JOB);
  await readiness.settle([{url: other.url, questions: SIMPLE.questions}]);
  assert.equal(calls.store.filter(([, method]) => method === 'update').length, 2, 'both are stored');
});

test('a failed match leaves the read unmatched and unstored, never ready on a guess', async () => {
  const {readiness, calls} = make({match: async () => { throw new Error('AI busy'); }});
  const done = await readiness.checkOne(JOB);
  assert.equal(done.check.match, undefined);
  assert.equal(calls.store.some(([, method]) => method === 'update'), false);
});

// Why (13 Dec 2026, the end-to-end run): the schedule stored 8 checks, the window never heard of them, and Ready to send showed 6 jobs where the report said 8.
test('every stored check is told to the window, whoever asked for it; one that was not stored is not', async () => {
  const told = [], made = make({onStored: (...args) => told.push(args)});
  await made.readiness.checkOne({...JOB, kit: true});
  assert.deepEqual(told.map(([url, read]) => [url, read.match.missing]), [[JOB.url, []]]);
  const none = make({record: null, onStored: (...args) => told.push(args)});
  await none.readiness.checkOne({...JOB, kit: true});
  assert.equal(told.length, 1);
});

// Why (13 Dec 2026, live check): every check and every scheduled run opened a posting that answers 404 again.
test('a posting that is gone is kept on the job, so the next check opens no browser for it; the same job posted again is read again', async () => {
  const gone = {unreadable: true, why: 'posting_gone'};
  assert.equal(storable(gone), true);
  const entry = unpack(pack(gone, {posted: '2026-12-01'}));
  assert.deepEqual(entry.read, gone);
  const text = pack(gone, {posted: '2026-12-01'});
  assert.deepEqual(rowCheck({apply_readiness: text, posted_at: '2026-12-01'}), {...gone, stored: true});
  assert.equal(rowCheck({apply_readiness: text, posted_at: '2026-12-10'}), null);
});

// Seen live (13 Dec 2026): 3 of the 10 best matches were gone, and stayed among the best matches after the check had found out.
// Coordinator: only the site's own 404 or 410 closes a job; a page the AI reads as closed may be a wrong reading, which must not hide an open job.
const GONE = {unreadable: true, why: 'posting_gone'}, NOT_THERE = {...GONE, answered: 404};
async function goneWith(record, read, extra = {}) {
  const rig = make({record, read, ...extra});
  await rig.readiness.applyReadiness({...JOB, kit: true});
  return {...rig, written: rig.calls.store.filter(([, method]) => method !== 'get')};
}
test('a site that answers 404 or 410 moves the job to the store\'s own Closed; a job with no application closes its match', async () => {
  for (const stage of ['Saved', 'Kit ready', '']) for (const answered of [404, 410]) {
    const {written: [[entity, method, {app_id, fields}], ...more]} = await goneWith({id: 'r1', stage, apply_readiness: ''}, {...GONE, answered});
    assert.deepEqual([entity, method, app_id, fields.stage, more.length], ['applications', 'update', 'r1', 'Closed', 0], stage);
    assert.deepEqual(unpack(fields.apply_readiness).read, GONE);
  }
  assert.deepEqual((await goneWith(null, NOT_THERE)).written, [['matches', 'set_status', {url: JOB.url, status: 'Closed'}]]);
});

test('a page only the AI calls closed keeps the job\'s stage; its check is kept, with or without an application, and nothing opens it again', async () => {
  const kept = await goneWith({id: 'r1', stage: 'Saved', apply_readiness: ''}, GONE);
  assert.deepEqual(Object.keys(kept.written[0][2].fields), ['apply_readiness']);
  const bare = await goneWith(null, GONE);
  assert.deepEqual(bare.written, []);
  assert.deepEqual(await bare.readiness.keptCheck(JOB), GONE);
  assert.deepEqual(pendingCheck(bare.storage, JOB, NOW.getTime()), {...GONE, stored: true}, 'the list\'s row says it after a restart');
  await bare.readiness.applyReadiness({...JOB, kit: true});
  assert.equal(bare.calls.read, 1);
  assert.deepEqual(createPendingMatch(bare.storage, () => new Date(NOW.getTime() + 24 * 3600000)).due(), [], 'nothing to ask the AI about it');
});

test('an application under way or sent is never closed, even on a 404: not by its stage, nor while its form is open or filled', async () => {
  for (const stage of ['Applying', 'Applied', 'Interviewing']) assert.equal((await goneWith({id: 'r1', stage, apply_readiness: ''}, NOT_THERE)).written.length, stage === 'Applying' ? 1 : 0, `${stage}: a sent job is not even read (A184)`);
  for (const underWay of [async () => true, async () => { throw new Error('not known'); }]) {
    assert.deepEqual(Object.keys((await goneWith({id: 'r1', stage: 'Kit ready', apply_readiness: ''}, NOT_THERE, {underWay})).written[0][2].fields), ['apply_readiness']);
    assert.deepEqual((await goneWith(null, NOT_THERE, {underWay})).written, []);
  }
});

test('a page that only could not be read closes nothing', async () => {
  const {readiness, calls} = make({record: {id: 'r1', stage: 'Saved', apply_readiness: ''}, read: {unreadable: true, why: 'timeout'}});
  await readiness.applyReadiness({...JOB, kit: true});
  assert.equal(calls.store.some(([, method]) => method !== 'get'), false);
});

// Why (13 Dec 2026, the owner's own app and the twin): without Jobadabra's browser each job of a check drafted its kit for 40 s, read nothing and said "Not checked" with no reason.
test('a check asked for its form drafts no kit while no form can be read, and says why', async () => {
  for (const why of ['noBrowser', 'busy']) {
    const {readiness, calls} = make({cannotRead: () => why});
    const done = await readiness.applyReadiness(JOB, {form: true});
    assert.deepEqual([calls.kit, calls.read, done.check, done.stored], [[], 0, {unreadable: true, why}, false], why);
    assert.equal(calls.store.some(([, method]) => method === 'update'), false, 'nothing is stored');
  }
});

test('a stored check needs no browser, and an Apply press still gets its kit without one', async () => {
  const match = {missing: [], unjudged: 0}, record = {id: 'r1', apply_readiness: pack({...SIMPLE, match}, {posted: JOB.posted_at, now: NOW})};
  const held = make({record, cannotRead: () => 'noBrowser'});
  assert.equal((await held.readiness.applyReadiness({...JOB, kit: true}, {form: true})).stored, true);
  const press = make({cannotRead: () => 'noBrowser'});
  assert.equal((await press.readiness.applyReadiness(JOB, {notices: 'all'})).kit.ok, true);
  assert.equal(press.calls.kit.length, 1, 'Standard fills in Chrome: its kit does not wait for the hidden browser');
});

// Seen live (13 Dec 2026): "the question judgment failed 502 … Free AI could not answer just now" after 10 forms were read; the reads were thrown away and the rows said "answers not checked" for good.
const BUSY = async asked => Object.fromEntries(asked.map(({url, questions}) => [url, {missing: [], unjudged: questions.length, unnamed: 0}]));
const GOOD = async asked => Object.fromEntries(asked.map(({url}) => [url, {missing: [], unjudged: 0, unnamed: 0}]));
test('a failed match keeps the read and its questions: the next check opens no browser, and only the questions are asked again', async () => {
  let match = BUSY;
  const {readiness, calls, record} = make({match: asked => match(asked)});
  await readiness.applyReadiness({...JOB, kit: true});
  await readiness.settle([{url: JOB.url, questions: SIMPLE.questions}]);
  assert.equal(await readiness.storedCheck(JOB), null, 'a schedule, a batch or our servers never take it for a finished check');
  assert.deepEqual((await readiness.keptCheck(JOB)).questions, SIMPLE.questions);
  match = GOOD;
  const again = await readiness.checkOne({...JOB, kit: true});
  assert.deepEqual([calls.read, again.check.match.unjudged], [1, 0]);
  assert.equal(unpack(record().apply_readiness).read.match.unjudged, 0);
});

test('a kept form of another posting is read again', async () => {
  const {readiness} = make({match: BUSY});
  await readiness.applyReadiness({...JOB, kit: true});
  assert.equal(await readiness.keptCheck({...JOB, posted_at: '2026-11-05'}), null);
});

test('the app matches a kept form again by itself, later and later, and tells the window when it is done', async () => {
  let now = NOW.getTime(), match = BUSY, asks = 0;
  const told = [], {readiness, record} = make({clock: () => new Date(now), onStored: (url, read) => told.push({url, read}), match: asked => { asks += 1; return match(asked); }});
  await readiness.applyReadiness({...JOB, kit: true});
  await readiness.settle([{url: JOB.url, questions: SIMPLE.questions}]);
  await readiness.retry();
  assert.equal(asks, 1, 'not at once');
  now += 15 * 60000;
  await readiness.retry();
  assert.equal(asks, 2);
  now += 10 * 60000;
  await readiness.retry();
  assert.equal(asks, 2, 'a second failure waits longer');
  match = GOOD;
  now += 60 * 60000;
  await readiness.retry();
  assert.deepEqual([asks, told.map(({url, read}) => [url, read.match.unjudged])], [3, [[JOB.url, 0]]]);
  assert.ok(record().apply_readiness);
  now += 24 * 3600000;
  await readiness.retry();
  assert.equal(asks, 3, 'nothing is left to ask');
});

test('Stop before the match keeps what was read, and a form is dropped from the wait after two weeks', async () => {
  let now = NOW.getTime();
  const {readiness, calls} = make({clock: () => new Date(now), match: BUSY});
  await readiness.applyReadiness({...JOB, kit: true});
  readiness.cancel();
  assert.ok(await readiness.keptCheck(JOB));
  now += 15 * 24 * 3600000;
  assert.equal(await readiness.keptCheck(JOB), null);
  await readiness.applyReadiness({...JOB, kit: true});
  assert.equal(calls.read, 2);
});

test('the match has a time limit: an AI that says nothing ends as a failed match', async () => {
  const {withinLimit} = await import('../../../lib/pending-match.js');
  const lines = [];
  assert.deepEqual(await withinLimit(() => new Promise(() => {}), {ms: 5, log: (...line) => lines.push(line)})([]), {});
  assert.equal(lines.length, 1);
  assert.deepEqual(await withinLimit(async () => ({a: 1}), {ms: 1000})([]), {a: 1});
});

// Seen in the staging app (13 Dec 2026): six jobs lacked the same two answers; after both were saved only the opened job moved up.
test('after a saved answer every stored check that lacked something is compared again in ONE match; only those that changed are stored and told', async () => {
  const lacks = label => pack({...SIMPLE, match: {missing: [{kind: 'answer', label, asked: label}], unjudged: 0, unnamed: 0}}, {posted: '2026-11-01', now: NOW});
  const rows = {a: lacks('Phone'), b: lacks('Phone'), c: lacks('Notice period'), done: pack({...SIMPLE, match: {missing: [], unjudged: 0}}, {now: NOW}), none: ''}, asked = [], told = [], lists = [];
  const readiness = createReadiness({storage: {}, clock: () => NOW, onStored: url => told.push(url),
    compare: async reads => { asked.push(reads.map(read => read.url)); return Object.fromEntries(reads.map(read => [read.url, {missing: read.url === 'c' ? [{kind: 'answer', label: 'Notice period', asked: 'Notice period'}] : [], unjudged: 0, unnamed: 0}])); },
    call: async (_, entity, method, args) => {
      if (method === 'list') { lists.push(args); return Object.entries(rows).map(([url, apply_readiness]) => ({id: url, url, apply_readiness})); }
      if (method === 'get') return {id: args.url, apply_readiness: rows[args.url]};
      rows[args.app_id] = args.fields.apply_readiness;
      return {};
    }});
  assert.equal(await readiness.compareAgain(), 2);
  assert.deepEqual(asked, [['a', 'b', 'c']]);
  assert.deepEqual(told, ['a', 'b']);
  assert.deepEqual(unpack(rows.a).read.match.missing, []);
  assert.equal(unpack(rows.a).posted, '2026-11-01', 'still the check of the same posting');
  assert.deepEqual(lists, [{stages: ['Saved', 'Kit ready']}]);
  assert.equal(await readiness.compareAgain(), 0, 'c still lacks its answer');
});

test('the schedule can tell somebody asked for a check: while it runs and a minute after, never because of its own', async () => {
  let now = 1e12, free = () => {};
  const readiness = createReadiness({storage: {}, call: async () => null, clock: () => new Date(now), readForm: () => new Promise(resolve => { free = () => resolve(null); }), prepareKit: async () => ({ok: true})});
  const go = async options => { const done = readiness.applyReadiness({url: 'https://jobs.example.test/k', kit: true}, options); await new Promise(resolve => setImmediate(resolve)); const during = readiness.askedNow(); free(); await done; return during; };
  assert.equal(await go({schedule: true}), false);
  assert.equal(readiness.askedNow(), false);
  assert.equal(await go(), true);
  now += 59_000; assert.equal(readiness.askedNow(), true);
  now += 1000; assert.equal(readiness.askedNow(), false);
});

/** A step whose form read is held until `open()`, on a record that keeps what is stored. */
function heldStep({read = SIMPLE, kit = () => ({ok: true})} = {}) {
  const gate = Promise.withResolvers(), calls = {kit: 0, read: 0};
  let record = {id: 'r1', apply_readiness: ''}, settings = {};
  const readiness = createReadiness({storage: {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; }}, clock: () => NOW,
    prepareKit: async () => { calls.kit += 1; return kit(); },
    readForm: async () => { calls.read += 1; await gate.promise; return read; },
    match: async () => ({}), compare: async () => ({}),
    call: async (_, entity, method, kwargs) => { if (method === 'update') record = {...record, ...kwargs.fields}; return record; }});
  return {readiness, calls, open: gate.resolve};
}

// Why (14 Dec 2026, red main 49194028509): the schedule was reading a job when the person pressed Check, and the same page was opened twice and its kit drafted twice.
test('a job checked while the schedule is reading it joins that read: one kit, one page opened, the same answer', async () => {
  const {readiness, calls, open} = heldStep();
  const schedule = readiness.checkOne(JOB, {schedule: true}), person = readiness.applyReadiness(JOB, {form: true});
  await new Promise(resolve => setImmediate(resolve));
  open();
  const [, found] = await Promise.all([schedule, person]);
  assert.deepEqual(calls, {kit: 1, read: 1});
  assert.equal(found.check.why, SIMPLE.why);
  assert.equal(found.kit.ok, true);
});

test('the second check of a job still opens the page when the first could not read it, and drafts again when its draft failed; another job never waits', async () => {
  const {readiness, calls, open} = heldStep({read: {unreadable: true, why: 'timeout'}, kit: () => ({ok: false, error: 'no posting'})});
  const both = [readiness.applyReadiness(JOB, {schedule: true}), readiness.applyReadiness(JOB), readiness.applyReadiness({...JOB, url: 'https://jobs.example/b'})];
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.read, 2, 'the first job and the other one');
  open();
  assert.equal((await Promise.all(both))[1].kit.error, 'no posting');
  assert.deepEqual(calls, {kit: 3, read: 3});
});

test('Stop while a check waits for another one of the same job ends it: no draft, no page; an Apply press that waits still gets its kit', async () => {
  const {readiness, calls, open} = heldStep({read: null});
  const schedule = readiness.applyReadiness(JOB, {schedule: true}), check = readiness.applyReadiness(JOB, {form: true});
  await new Promise(resolve => setImmediate(resolve));
  readiness.cancel();
  open();
  await schedule;
  assert.equal((await check).cancelled, true);
  assert.deepEqual(calls, {kit: 1, read: 1});
  const other = heldStep({read: null}), first = other.readiness.applyReadiness(JOB, {schedule: true}), press = other.readiness.applyReadiness(JOB, {notices: 'all'});
  await new Promise(resolve => setImmediate(resolve));
  other.readiness.cancel();
  other.open();
  await first;
  assert.equal((await press).kit.ok, true);
});
