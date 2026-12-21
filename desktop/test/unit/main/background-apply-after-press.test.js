// A Send with no confirmation keeps what the page was after it (A63/A65): saved only while the outcome is unknown, and never frees a second press.
// Guard: safety — without it a "moved on" or "form still open" word could outlive the unknown outcome or let a second Send go out.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../../../lib/background-apply-store.js';

const config = {mode: 'auto', chosenAt: '2026-10-27T10:00:00Z', autoConfirmedAt: '2026-10-27T10:00:01Z', answers: 'facts', auto: {waitMin: 10}};
const ready = {answer: 'ready', step: 'final', submitControl: 'Send my application', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'page-1'};
function rig({now, realNow, saved = markdown => markdown} = {}) {
  let time = Date.parse('2026-10-27T12:00:00Z'), id = 0, failed = false;
  const apps = new Map(), sections = new Map(), events = [];
  const call = async (_storage, entity, method, args) => {
    if (failed) throw new Error('store unavailable');
    if (entity === 'applications') {
      if (method === 'get') return apps.get(args.url) || null;
      if (method === 'list') return [...apps.values()];
      if (method === 'section') return sections.get(`${args.app_id}:${args.name}`) || '';
      if (method === 'set_section') { sections.set(`${args.app_id}:${args.name}`, saved(args.markdown)); return null; }
    }
    if (entity === 'matches' && method === 'get') return null;
    if (entity === 'events' && method === 'list') return events.filter(e => !args.kind || e.kind === args.kind);
    if (entity === 'events' && method === 'add') { const old = events.find(e => e.source_id === args.source_id); if (old) return old; const row = {...args, id: `e${++id}`}; events.push(row); return row; }
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const make = (storage = {}, stopped = () => false) => createBackgroundApplyStore(storage, {call, now: now || (() => time), realNow: realNow || (() => time), uuid: () => `attempt-${++id}`, stopped});
  const add = (suffix = '1', company = 'Fictional Cloud') => {
    const job = {id: `job-${suffix}`, url: `https://jobs.example.test/${suffix}`, fit: 90, company, stage: 'Kit ready'};
    apps.set(job.url, job);
    sections.set(`${job.id}:📝 Application kit`, '```json\n{"eligible":true,"answers":[]}\n```');
    return job;
  };
  return {make, add, apps, events, advance: ms => { time += ms; }, fail: () => { failed = true; }, setSection: (id, state) => sections.set(`${id}:Background Apply`, JSON.stringify(state)),
    setKit: (id, kit) => sections.set(`${id}:📝 Application kit`, kit === null ? '' : `\`\`\`json\n${JSON.stringify(kit)}\n\`\`\``)};
}
async function prepared(r, job = r.add(), mode = 'auto', opts = config, storage = {}) {
  const store = r.make(storage), row = await store.queue(job.url, `session-${job.id}`, mode, {...opts, mode});
  assert.equal((await store.claim(job.url, row.session, 'owned-browser')).ok, true);
  await store.ready(job.url, row.session, 'owned-browser', ready);
  return {store, job, session: row.session};
}

// A63/A65 (owner via coordinator 27, 21 Dec 2026): after a Send with no confirmation the app keeps one word for what the page was, with the press time, and never past an unknown outcome.
test('a Send with no confirmation keeps what the page was after it, only while the outcome is unknown, and never frees a second press', async () => {
  const waitNow = {...config, auto: {...config.auto, waitMin: 0}};
  for (const word of ['form', 'moved']) {
    const r = rig(), {store, job, session} = await prepared(r, r.add(word), 'auto', waitNow);
    assert.equal((await store.reserve(job.url, session, 'owned-browser', ready, waitNow)).submit, true);
    const state = await store.handoff(job.url, session, 'owned-browser', 'submission_outcome_unknown', undefined, '', word);
    assert.equal(state.reason, 'submission_outcome_unknown');
    assert.equal(state.afterPress, word);
    assert.ok(state.submittedAt > 0, 'the press time stays with it');
    assert.equal((await store.read(job.url)).afterPress, word, 'saved, not only returned');
    assert.equal((await store.reserve(job.url, session, 'new-browser', ready, waitNow)).submit, false, 'a second attempt never goes out');
    const said = await store.notSent(job.url);
    assert.equal(said.reason, 'not_sent');
    assert.equal(said.afterPress, undefined, 'the word goes when the outcome is no longer unknown');
  }
  const r = rig(), {store, job, session} = await prepared(r, r.add('x'), 'auto', waitNow);
  await store.reserve(job.url, session, 'owned-browser', ready, waitNow);
  assert.equal((await store.handoff(job.url, session, 'owned-browser', 'submission_outcome_unknown', undefined, '', 'nonsense')).afterPress, undefined, 'only form or moved is kept');
  const quit = rig(), q = await prepared(quit, quit.add('q'), 'auto', waitNow);
  await q.store.reserve(q.job.url, q.session, 'owned-browser', ready, waitNow);
  const interrupted = await quit.make().interrupted(q.job.url, q.session);
  assert.equal(interrupted.afterPress, undefined, 'a quit knows nothing of the page: the person is asked');
  const late = await quit.make().handoff(q.job.url, q.session, 'owned-browser', 'submission_outcome_unknown', undefined, '', 'moved');
  assert.equal(late.afterPress, 'moved', 'a read that comes after a quit fills the word in once');
});

// Codex on #5087: a person's own Send on a form that was handed back first (a question, a check) goes through its own branch; the page's word must come with it.
test('the page\'s word also comes with the upgrade of a handed-back form to an unknown outcome', async () => {
  const waitNow = {...config, auto: {...config.auto, waitMin: 0}}, r = rig(), {store, job, session} = await prepared(r, r.add('h'), 'auto', waitNow);
  await store.handoff(job.url, session, 'owned-browser', 'incomplete_or_uncertain');
  const state = await store.handoff(job.url, session, 'owned-browser', 'submission_outcome_unknown', undefined, '', 'moved');
  assert.equal(state.reason, 'submission_outcome_unknown');
  assert.equal(state.afterPress, 'moved');
  assert.ok(state.attempt, 'its press is reserved: never a second one');
});

// Codex on #5087: the first Send left the form open, the person fixed it and pressed Send again: that press's read replaces the first; a late report of the first changes nothing.
test('a later press replaces what the page was, a late report of an earlier press does not', async () => {
  const waitNow = {...config, auto: {...config.auto, waitMin: 0}}, r = rig(), {store, job, session} = await prepared(r, r.add('n'), 'auto', waitNow);
  const say = (word, at) => store.handoff(job.url, session, 'owned-browser', 'submission_outcome_unknown', undefined, '', word, at);
  await store.handoff(job.url, session, 'owned-browser', 'incomplete_or_uncertain');
  assert.equal((await say('form', 100)).afterPress, 'form');
  assert.equal((await say('moved', 100)).afterPress, 'form', 'the same read reported again changes nothing');
  assert.equal((await say('moved', 200)).afterPress, 'moved', 'the person pressed again and the page moved on');
  assert.equal((await say('form', 150)).afterPress, 'moved', 'an earlier read reported late');
  assert.equal((await say('', 300)).afterPress, undefined, 'a later press with no clear page is unknown again: "Was this sent?"');
  assert.equal((await say('moved', 150)).afterPress, undefined, 'an earlier read reported late never refills it (Codex on #5087)');
});

// #5097 brings a kept form with an unknown Submit back after a restart; a page that moved on has no form to bring back and stays in Sent.
test('a run whose page moved on after the press is not filled again after a restart', async () => {
  const {unsureComesBack} = await import('../../../lib/unsure-restore.js');
  const run = afterPress => ({state: 'needs_user_handoff', reason: 'submission_outcome_unknown', mode: 'auto', reopens: [], afterPress});
  assert.equal(unsureComesBack(run('form'), {now: 1000}), true);
  assert.equal(unsureComesBack(run(undefined), {now: 1000}), true);
  assert.equal(unsureComesBack(run('moved'), {now: 1000}), false);
});

// #5097 fills a refused form again after a restart: it must still say it was refused, through the refill and its hand-over.
test('a refused application filled again after a restart keeps its word', async () => {
  const {handedWord, keptAfter} = await import('../../../lib/after-send.js');
  const refilling = {state: 'queued', reason: '', unsurePress: true};
  assert.deepEqual(keptAfter(refilling, {afterPress: 'spam', afterAt: 5}), {afterPress: 'spam', afterAt: 5});
  assert.equal(handedWord({unsurePress: true, afterPress: 'spam'}, 'review_requested', ''), 'spam');
  assert.equal(handedWord({unsurePress: true, afterPress: 'spam'}, 'submission_outcome_unknown', '', 0), 'spam', 'the hand-over of the refill itself reads no page');
  assert.equal(handedWord({unsurePress: true, afterPress: 'spam'}, 'submission_outcome_unknown', '', 9), '', 'a read of a later press replaces the old word, also with unknown');
  assert.equal(handedWord({afterPress: 'spam'}, 'review_requested', ''), '', 'a run that is not filled again after a press keeps none');
  assert.deepEqual(keptAfter({state: 'queued', reason: ''}, {afterPress: 'spam', afterAt: 5}), {});
});
