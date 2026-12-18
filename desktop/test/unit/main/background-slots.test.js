// The 10 background slots are for forms holding a page in the hidden browser: a handed-over form whose page is closed keeps its row but not a slot, and canQueue says "full" before a check.
// Why (owner's tester, 18 Dec 2026, via coordinator 27): 10 closed hand-offs (CAPTCHA, app updated) kept every slot, so no new job could start; a Full automation batch ran its whole check before the refusal.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyController} from '../../../lib/background-apply-controller.js';
import {MAX_BACKGROUND_SESSIONS} from '../../../lib/background-slots.js';

const FULL = `At most ${MAX_BACKGROUND_SESSIONS} background forms can stay open. Finish or cancel one first.`;
const job = {url: 'https://jobs.example.test/new', title: 'Fictional role', company: 'Example Air'};
const rows = (state, prefix = 'held') => Array.from({length: MAX_BACKGROUND_SESSIONS}, (_, index) => ({id: `${prefix}-${index}`, url: `https://jobs.example.test/${prefix}-${index}`, background: {state}}));

function controller(held, pages, queued = []) {
  return createBackgroundApplyController({}, {
    config: () => ({mode: 'fill', chosenAt: 'c1'}), token: () => 'fictional-token', log() {},
    store: {queue: async (url, session, mode) => { queued.push(url); return {ok: true, url, session, mode, state: 'queued'}; }, read: async () => null},
    browser: {ready: () => true, start: async () => ({owner: 'o1'}), sessionsWithPage: async ids => { if (pages instanceof Error) throw pages; return new Set(ids.filter(id => pages.includes(id))); }},
    terminals: {list: () => held, byUrl: () => null, record: () => null, startForm: item => ({...item, background: {state: 'queued'}})},
  });
}

test('10 handed-over forms whose pages are closed take no slot: a new job is queued, their rows stay', async () => {
  const held = rows('needs_user_handoff'), queued = [];
  const result = await controller(held, [], queued).enqueue([job], 'fill');
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(queued, [job.url]);
  assert.equal(held.length, MAX_BACKGROUND_SESSIONS, 'the closed forms keep their rows (and their kept form, Fill it again)');
});

test('canQueue answers "full" before any check when 10 forms hold a live page, the same words as enqueue', async () => {
  for (const [why, held, pages] of [['10 filling', rows('filling'), []], ['10 hand-offs with their page open', rows('needs_user_handoff'), rows('x').map((_, i) => `held-${i}`)]]) {
    const can = await controller(held, pages).canQueue('fill', {chosenAt: 'c1'}, [job]);
    assert.equal(can.ok, false, why);
    assert.equal(can.error, FULL, why);
    assert.deepEqual(can.outcomes, [{url: job.url, title: job.title, company: job.company, status: 'not-started', reason: FULL}], why);
    const queued = [];
    assert.equal((await controller(held, pages, queued).enqueue([job], 'fill')).error, FULL, why);
    assert.deepEqual(queued, [], why);
  }
});

test('a browser that does not answer the page check counts every form, as before', async () => {
  const can = await controller(rows('needs_user_handoff'), new Error('not answering')).canQueue('fill', {chosenAt: 'c1'}, [job]);
  assert.equal(can.error, FULL);
});

test('canQueue with room still answers ok', async () => {
  assert.deepEqual(await controller(rows('filling').slice(0, 9), []).canQueue('fill', {chosenAt: 'c1'}, [job]), {ok: true});
});

test('a batch larger than the remaining room is refused with the actual number of available slots', async () => {
  const oneLeft = controller(rows('filling').slice(0, 9), []);
  const second = {...job, url: 'https://jobs.example.test/second'};
  const capacity = await oneLeft.canQueue('fill', {chosenAt: 'c1'}, [job, second]);
  assert.equal(capacity.ok, false);
  assert.match(capacity.error, /Available background slots: 1.*need a slot: 2.*Standard automation in Chrome/);
  assert.equal(capacity.outcomes.length, 2);
});
