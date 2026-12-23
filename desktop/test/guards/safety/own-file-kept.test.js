// Guard: safety — a file the person chose by hand is the one a refilled form gets, and Full automation never sends while the page is not known to hold that very file.
// The page's side, the file going back into its slot: app-core/test/own-file-in-page.test.js (a real DOM).
// Why (20 Dec 2026, coordinator 27): only the page held the chosen file, so a form filled again got the kit's CV, and Full automation could send the wrong one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';
import {goingOn} from '../../../lib/cloud-quit.js';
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
  let now = 1000, files = [], fields = [{id: 'first', type: 'text', label: 'First name', value: 'Ada'}];
  const kept = createKeptForms(path.join(dir, 'kept'), {now: () => now});
  const keeper = createFormKeeper({kept, page: async () => 'ws://held', send: async () => {},
    read: async () => ({url: `${JOB}/apply`, snapshot: {fields, files}})});
  return {dir, chosen, kept, keeper, holds: (...held) => { files = held; }, reads: (...read) => { fields = read; }, later: ms => { now += ms; }, restore: () => keeper.launch({session: 's1', url: JOB}, {restoredAt: 1}, 'queued')};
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
  r.holds(KITS); await r.keeper.snap(ITEM);   // a later read never replaces it with an empty list (Codex on #5031)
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
  const storage = {dir, settings: () => ({cloudConsent: {version: CONSENT_VERSION, at: '2026-12-13T10:00:00Z'}, plan: {at: Date.now(), status: {plan: 'pro', active: true}}, hostedSearch: {on: true}})};   // clock: relative, the plan answer is "fresh" against the real clock
  const auto = {id: 's1', url: JOB, background: {mode: 'auto', state: 'filling'}}, quit = files => goingOn(storage, [auto], {real: () => true, ownFile: (url, id) => files.own(url, id)});
  const files = createKeptForms(path.join(dir, 'kept')).files;
  assert.deepEqual(quit(files), [auto], 'positive control: with no chosen file it goes on there');
  fs.mkdirSync(path.join(dir, 'kept', 'files', 's1'), {recursive: true});
  fs.writeFileSync(path.join(dir, 'kept', 'files', 's1', 'files.json'), '{broken');
  assert.deepEqual(quit(files), []);
});

// Why (20 Dec 2026, ae on #5008, coordinator 27): files went by their own list, so "Fill it again" put our CV back into a field the person had emptied on purpose.
test('a file field the person emptied stays empty through Fill it again, and the job waits for them', async t => {
  const r = rig(t), removed = {...KITS, name: '', size: 0, emptied: 'stay-1'};
  r.holds(KITS); await r.keeper.snap(ITEM);   // our fill put the kit's CV in
  assert.deepEqual(r.kept.files.forJob(JOB), [], 'our own file is nothing to give back');
  r.holds(removed); await r.keeper.snap(ITEM, {byPerson: true});   // the person took it out
  assert.deepEqual(r.kept.files.forJob(JOB), [{slot: 'cv', label: '', name: '', type: '', data: '', cleared: true}], 'kept empty for every fill');
  assert.deepEqual([r.keeper.filesLeft('s1').length, r.keeper.fileLeft('s1')], [1, true], 'the one Submit gate waits for the person');
  r.keeper.settle('s1', {state: 'needs_user_handoff', manualOverride: true, reason: 'stopped'});
  await r.keeper.launch({session: 's2', url: sessionTabUrl(JOB, 's2')}, {}, 'queued');   // Fill it again
  assert.equal(r.kept.files.forJob(JOB)[0]?.cleared, true, 'the new session keeps it empty');
  r.holds({...KITS, name: '', size: 0}); await r.keeper.snap({id: 's2', url: JOB});
  assert.equal(r.keeper.filesLeft('s2').length, 1, 'an empty slot never proves it');
  r.kept.files.add('s2', JOB, {slot: 'cv', label: ''}, r.chosen);   // they choose a file for it
  assert.deepEqual([r.kept.files.forJob(JOB).map(each => each.name), r.keeper.filesLeft('s2')], [['my-best-cv.pdf'], []]);
});

// Codex on #5031: the live edit read carried no file slots, so a CV removed in the live view was never kept.
test('a CV the person removes in the live view is kept emptied by the edit checkpoint', async t => {
  const r = rig(t), item = {...ITEM, background: {state: 'ready_for_review'}};
  let edit = null;
  const keeper = createFormKeeper({kept: r.kept, page: async () => 'ws://held', send: async () => {}, editMs: 1,
    read: async () => ({url: `${JOB}/apply`, snapshot: {fields: [{id: 'first', type: 'text', label: 'First name', value: 'Ada'}], files: [KITS]}}), readEdit: async () => edit});
  await keeper.snap(item);
  edit = {url: `${JOB}/apply`, snapshot: {fields: [{id: 'first', type: 'text', label: 'First name', value: 'Ada'}], files: [{...KITS, name: '', size: 0, emptied: 'stay-1'}]}};
  await keeper.keepEdit('s1', () => item);
  assert.equal(r.kept.files.forJob(JOB)[0]?.cleared, true);
});

// Claude review on #5031: a count of text answers read empty could not tell a reload on a form with fewer than two of them.
test('an empty slot is never theirs from our own read, nor from a page that loaded again (a new input, no emptied mark)', async t => {
  const r = rig(t), empty = {...KITS, name: '', size: 0};
  r.holds(KITS); await r.keeper.snap(ITEM);
  r.holds({...empty, emptied: 'stay-1'}); await r.keeper.snap(ITEM);
  assert.deepEqual(r.kept.files.forJob(JOB), [], 'a read of ours');
  await r.keeper.snap(ITEM, {byPerson: true});
  assert.deepEqual(r.kept.files.forJob(JOB), [], 'it was empty before the form was theirs, so it is not their doing');
  r.holds(KITS); await r.keeper.snap(ITEM);
  r.reads(); r.holds(empty); await r.keeper.snap(ITEM, {byPerson: true});
  assert.deepEqual(r.kept.files.forJob(JOB), [], 'reloaded, with no text answer at all');
});

test('a file chosen in the live view and removed as the next action is kept emptied, not put back', async t => {
  const r = rig(t);
  await r.keeper.snap(ITEM);
  r.kept.files.add('s1', JOB, {slot: 'cv', label: ''}, r.chosen);
  r.holds({slot: 'cv', name: '', size: 0, emptied: 'stay-1'}); await r.keeper.snap(ITEM, {byPerson: true});
  assert.deepEqual(r.kept.files.forJob(JOB).map(each => [each.name, each.cleared]), [['', true]]);
});

// Codex on #5031: the label may carry the file's name, and a site may take the file and reset its input before the person removes it.
test('a removal is known by the file\'s own stay in its input, whatever the label says or the site did in between', async t => {
  for (const between of [[], [{...MINE, label: 'CV my-best-cv.pdf', name: '', size: 0}]]) {
    const r = rig(t);
    r.kept.files.add('s1', JOB, {slot: 'cv', label: 'CV'}, r.chosen);
    r.holds({...MINE, label: 'CV my-best-cv.pdf'}); await r.keeper.snap(ITEM, {byPerson: true});
    if (between.length) { r.holds(...between); await r.keeper.snap(ITEM, {byPerson: true}); assert.equal(r.kept.files.forJob(JOB)[0].name, 'my-best-cv.pdf', 'the reset is no removal'); }
    r.holds({slot: 'cv', label: 'Add a CV', name: '', size: 0, emptied: 'stay-1'}); await r.keeper.snap(ITEM, {byPerson: true});
    assert.deepEqual(r.kept.files.forJob(JOB).map(each => [each.name, each.cleared]), [['', true]]);
  }
});

// Codex on #5031: the slot's label changed after the removal, so its cleared mark outlived the file chosen next and the job waited for a file it had.
test('a file chosen for an emptied slot ends the hold though its label changed; another slot of the same name keeps its own', async t => {
  for (const [alone, left] of [[true, []], [false, ['']]]) {
    const r = rig(t), chosen = {...MINE, label: 'Upload CV'};
    r.holds({slot: 'cv', label: 'CV', name: '', size: 0, emptied: 'stay-1'}); await r.keeper.snap(ITEM, {byPerson: true});
    r.kept.files.add('s1', JOB, {slot: 'cv', label: 'Upload CV', alone}, r.chosen);
    r.holds(...(alone ? [chosen] : [chosen, {slot: 'cv', label: 'CV', name: '', size: 0}])); await r.keeper.snap(ITEM);
    assert.deepEqual(r.keeper.filesLeft('s1'), left, `alone: ${alone}`);
  }
});
