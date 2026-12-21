// Guard: safety — a file the person chose by hand is the one a refilled form gets, and Full automation never sends while the page is not known to hold that very file.
// The page's side, the file going back into its slot: app-core/test/own-file-in-page.test.js (a real DOM).
// Why (20 Dec 2026, coordinator 27): only the page held the chosen file, so a form filled again got the kit's CV, and Full automation could send the wrong one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {offerFor} from '../../../lib/cloud-quit.js';
import {CONSENT_VERSION} from '../../../lib/cloud-consent.js';
import {createKeptForms} from '../../../lib/kept-forms.js';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';
import {sessionTabUrl} from '../../../lib/session-tab.js';

const JOB = 'https://jobs.example.test/role-1', ITEM = {id: 's1', url: JOB}, b64 = text => Buffer.from(text).toString('base64');
const KIT = {name: 'CV_Ada_Example.pdf', type: 'application/pdf', data: b64('the kit CV')};
const CV_SLOT = {slot: 'cv', label: 'Upload your CV'};

function rig(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-file-')), chosen = path.join(dir, 'my-best-cv.pdf');
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  fs.writeFileSync(chosen, 'the CV Ada chose');
  let now = 1000, files = [];
  const kept = createKeptForms(path.join(dir, 'kept'), {now: () => now});
  const keeper = createFormKeeper({kept, page: async () => 'ws://held', send: async () => {},
    read: async () => ({url: `${JOB}/apply`, snapshot: {fields: [{id: 'first', type: 'text', label: 'First name', value: 'Ada'}], files}})});
  return {dir, chosen, kept, keeper, holds: (...held) => { files = held; }, later: ms => { now += ms; }, restore: () => keeper.launch({session: 's1', url: JOB}, {restoredAt: 1}, 'queued')};
}
const MINE = {slot: 'cv', name: 'my-best-cv.pdf', size: 16}, KITS = {slot: 'cv', name: KIT.name, size: 10};

test('a chosen file is copied at once, given back for its own job only, and goes with the form', t => {
  const r = rig(t);
  r.kept.files.add('s1', JOB, CV_SLOT, r.chosen);
  fs.rmSync(r.chosen);
  assert.deepEqual(r.kept.files.forJob(JOB), [{...CV_SLOT, name: 'my-best-cv.pdf', type: 'application/pdf', data: b64('the CV Ada chose')}]);
  assert.deepEqual(r.kept.files.forJob(`${JOB}?role=other`), [], 'never another job');
  if (process.platform !== 'win32') for (const name of fs.readdirSync(path.join(r.dir, 'kept', 'files', 's1'))) assert.equal(fs.statSync(path.join(r.dir, 'kept', 'files', 's1', name)).mode & 0o77, 0, name);
  r.later(31 * 24 * 60 * 60 * 1000); r.kept.sweep();
  assert.deepEqual(r.kept.files.forJob(JOB), [], 'gone after the keeping days');
});

test('a second choice for the slot replaces the first, and a sent or cancelled job drops both', t => {
  const r = rig(t), other = path.join(r.dir, 'second.pdf');
  fs.writeFileSync(other, 'second');
  r.kept.files.add('s1', JOB, CV_SLOT, r.chosen);
  r.kept.files.add('s1', JOB, CV_SLOT, other);
  assert.deepEqual(r.kept.files.forJob(JOB).map(each => each.name), ['second.pdf']);
  assert.equal(fs.readdirSync(path.join(r.dir, 'kept', 'files', 's1')).length, 2, 'the list and one copy');
  r.keeper.settle('s1', {state: 'receipt_confirmed'});
  assert.equal(fs.existsSync(path.join(r.dir, 'kept', 'files', 's1')), false);
});

test('after a restore the file counts only once the page itself is read holding it', async t => {
  const r = rig(t);
  r.kept.files.add('s1', JOB, CV_SLOT, r.chosen);
  assert.deepEqual(r.keeper.filesLeft('s1'), [], 'just chosen: it is in the page');
  assert.deepEqual([r.keeper.ownFile(JOB, 's1'), r.keeper.ownFile(JOB, 'next'), r.keeper.ownFile(`${JOB}?role=other`, 's9')], [true, true, false], 'so the job never goes to our servers (background-apply-cloud.js)');
  await r.restore();
  for (const held of [[], [{slot: 'cv', name: '', size: 0}], [KITS], [{...MINE, size: 10}], [MINE, MINE]]) {
    r.holds(...held); await r.keeper.snap(ITEM);
    assert.deepEqual(r.keeper.filesLeft('s1'), ['my-best-cv.pdf'], JSON.stringify(held));
  }
  r.holds(MINE); await r.keeper.snap(ITEM);
  assert.deepEqual(r.keeper.filesLeft('s1'), []);
  r.holds(KITS); await r.keeper.snap(ITEM);
  assert.deepEqual(r.keeper.filesLeft('s1'), ['my-best-cv.pdf'], 'the page now holds another file');
});

// Codex on #4984, 20 Dec 2026: a confirmed file the page then cleared still counted as in the form, so Full automation could send without it.
test('a confirmed file whose slot is then read empty is not in the form any more; a later step without that slot keeps it', async t => {
  const r = rig(t), empty = {...MINE, name: '', size: 0}, other = {...MINE, slot: 'letter', label: 'Cover letter', name: '', size: 0};
  r.kept.files.add('s1', JOB, CV_SLOT, r.chosen);
  const after = async (...held) => { r.holds(MINE); await r.keeper.snap(ITEM); assert.deepEqual(r.keeper.filesLeft('s1'), [], 'confirmed first'); r.holds(...held); await r.keeper.snap(ITEM); return r.keeper.filesLeft('s1'); };
  for (const held of [[empty], [empty, other], [{...empty, slot: 'cv-2', label: CV_SLOT.label}], [empty, empty]]) assert.deepEqual(await after(...held), ['my-best-cv.pdf'], JSON.stringify(held));
  for (const held of [[], [other]]) assert.deepEqual(await after(...held), [], `not on this step: ${JSON.stringify(held)}`);
});

test('a slot whose id changed is known by its title, when only one slot has it', async t => {
  const r = rig(t), moved = {...MINE, slot: 'cv-2', label: CV_SLOT.label};
  r.kept.files.add('s1', JOB, CV_SLOT, r.chosen);
  await r.restore();
  for (const held of [[{...moved, label: 'Certificates'}], [moved, {...moved, slot: 'cv-3', name: '', size: 0}], [{...moved, name: KIT.name, size: 10}]]) {
    r.holds(...held); await r.keeper.snap(ITEM);
    assert.deepEqual(r.keeper.filesLeft('s1'), ['my-best-cv.pdf'], JSON.stringify(held));
  }
  r.holds(moved); await r.keeper.snap(ITEM);
  assert.deepEqual(r.keeper.filesLeft('s1'), []);
});

test('Fill it again: the old session is stopped first, and the new one gets the file and waits until its page holds it', async t => {
  const r = rig(t);
  r.kept.files.add('s1', JOB, CV_SLOT, r.chosen);
  r.keeper.settle('s1', {state: 'needs_user_handoff', manualOverride: true, reason: 'stopped'});
  await r.keeper.launch({session: 'other', url: sessionTabUrl(`${JOB}?role=other`, 'other')}, {}, 'queued');
  assert.deepEqual(r.keeper.filesLeft('other'), [], 'never another job');
  await r.keeper.launch({session: 's2', url: sessionTabUrl(JOB, 's2')}, {}, 'queued');
  assert.deepEqual(r.kept.files.forJob(JOB).map(each => [each.name, each.data]), [['my-best-cv.pdf', b64('the CV Ada chose')]]);
  assert.deepEqual([r.keeper.filesLeft('s2'), r.keeper.fileLeft('s2')], [['my-best-cv.pdf'], 'my-best-cv.pdf'], 'the kit\'s CV alone is never sent');
  r.holds(MINE); await r.keeper.snap({id: 's2', url: JOB});
  assert.deepEqual([r.keeper.filesLeft('s2'), r.keeper.fileLeft('s2')], [[], '']);
  r.keeper.settle('s2', {state: 'needs_user_handoff', manualOverride: true, reason: 'cancelled'});
  assert.deepEqual(r.kept.files.forJob(JOB), [], 'a cancelled job keeps nothing');
});

test('a list that cannot be read and a file that cannot be copied both count as not in the form', async t => {
  const r = rig(t), file = path.join(r.dir, 'kept', 'files', 's1', 'files.json');
  assert.deepEqual(r.keeper.filesLeft('s1'), [], 'nothing was chosen');
  r.kept.files.add('s1', JOB, CV_SLOT, path.join(r.dir, 'gone.pdf'));
  await r.restore();
  assert.deepEqual(r.keeper.filesLeft('s1'), ['gone.pdf']);
  assert.equal(r.kept.files.forJob(JOB)[0].data, '');
  fs.writeFileSync(file, '{broken');
  assert.equal(r.keeper.filesLeft('s1').length, 1);
  assert.equal(r.keeper.fileLeft('s1'), true, 'the row still asks to check the file, with no name to say');
});

for (const [when, ...pages] of [['was never in the form', [KITS]], ['was there and the page cleared it', [MINE], [{...MINE, name: '', size: 0}]]]) test(`Full automation never sends while a chosen file ${when}`, async t => {
  const r = rig(t), sections = new Map([['job:📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [];
  const call = async (_, entity, method, args) => {
    if (method === 'get') return entity === 'applications' ? {id: 'job', url: JOB, stage: 'Kit ready'} : null;
    if (method === 'section') return sections.get(`job:${args.name}`) || '';
    if (method === 'set_section') return void sections.set(`job:${args.name}`, args.markdown);
    if (method === 'add') return void events.push(args);
    return [];
  };
  const store = createBackgroundApplyStore({}, {call, now: () => 5000, realNow: () => 5000, uuid: () => 'a1', stopped: () => false});
  const config = {mode: 'auto', chosenAt: '2026-12-20T10:00:00Z', autoConfirmedAt: '2026-12-20T10:00:01Z', auto: {waitMin: 0}};
  const proof = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p'};
  await store.queue(JOB, 's1', 'auto', config);
  await store.claim(JOB, 's1', 'owned');
  await store.ready(JOB, 's1', 'owned', proof);
  r.kept.files.add('s1', JOB, CV_SLOT, r.chosen);
  await r.restore();
  for (const page of pages) { r.holds(...page); await r.keeper.snap(ITEM); }
  const refused = await store.reserve(JOB, 's1', 'owned', {...proof, filesLeft: r.keeper.filesLeft('s1')}, config);
  assert.equal(refused.submit, false);
  assert.deepEqual([events.length, (await store.read(JOB)).state], [0, 'needs_user_handoff'], 'no press reserved: it waits for the person');
});

// Why (21 Dec 2026, Claude review of #5035): the quit asked only whether the address had a chosen file, so with a list that could not be read it promised a hand-over that never came.
test('a quit offers our servers nothing for a job whose list of chosen files cannot be read, as the hand-over itself does', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-file-quit-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const storage = {dir, settings: () => ({cloudConsent: {version: CONSENT_VERSION, at: '2026-12-13T10:00:00Z'}, plan: {at: Date.now(), status: {plan: 'pro', active: true}}, hosted: {on: true, email: 'ada@example.test'}})};   // clock: relative, the plan answer is "fresh" against the real clock
  const auto = {id: 's1', url: JOB, background: {mode: 'auto', state: 'filling'}}, quit = files => offerFor(storage, [auto], {real: () => true, ownFile: (url, id) => files.own(url, id)});
  const files = createKeptForms(path.join(dir, 'kept')).files;
  assert.ok(quit(files), 'positive control: with no chosen file it offers');
  fs.mkdirSync(path.join(dir, 'kept', 'files', 's1'), {recursive: true});
  fs.writeFileSync(path.join(dir, 'kept', 'files', 's1', 'files.json'), '{broken');
  assert.equal(quit(files), null);
});
