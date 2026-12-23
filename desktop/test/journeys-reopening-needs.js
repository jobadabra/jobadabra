// Guard: data — a job that waited for the person stays in Needs you while its page reopens after a restart, asks nothing of them then, and is judged like any other once the page is back.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {pipelineStage} from '../renderer/pipeline-stage.js';
import {needSections, nextStep} from '../renderer/next-step.js';

const T0 = Date.parse('2026-12-23T09:00:00Z'), url = 'https://jobs.example.test/role', session = 'session-1';
const config = {chosenAt: 'chosen-1', auto: {waitMin: 0}};

/** A queued job left as `change` says, then found by a restart. -> {store, saved: the state the restart wrote}. */
async function restarted(change) {
  const app = {id: 'app-1', url, stage: 'Kit ready', company: 'Fictional Cloud'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [];
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return args.url === url ? app : null;
    if (entity === 'applications' && method === 'list') return [app];
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'update') { Object.assign(app, args.fields); return app; }
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(event => !args.kind || event.kind === args.kind);
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    if (entity === 'matches') return null;
    throw new Error(`unexpected ${entity}.${method}`);
  };
  const make = () => createBackgroundApplyStore({}, {call, now: () => T0, realNow: () => T0, stopped: () => false});
  const queued = await make().queue(url, session, 'fill', {...config, mode: 'fill'});
  sections.set('Background Apply', JSON.stringify({...queued, owner: 'old-browser', ...change}));
  const store = make();
  return {store, saved: await store.restore(url, session)};
}
const row = state => ({id: session, kind: 'form', status: 'input', background: state});

for (const [name, change] of Object.entries({
  'a question left': {state: 'needs_user_handoff', manualOverride: true, reason: 'incomplete_or_uncertain'},
  'filled, one thing open': {state: 'ready_for_review', readyAt: T0},
})) {
  test(`A265: ${name}: the job stays in Needs you while its page reopens, with no button and not counted`, async () => {
    const {saved} = await restarted(change);
    assert.equal(saved.state, 'queued');
    assert.equal(pipelineStage(row(saved)), 'needs');
    assert.equal(pipelineStage(row({...saved, state: 'filling'})), 'needs');
    assert.deepEqual(needSections([{item: row(saved), step: nextStep(row(saved))}]).map(section => [section.name, section.rows[0].step[0]]), [['reopening', 'Reopening']]);
  });
}

test('A265: a job that was filling stays under Filling', async () => {
  const {saved} = await restarted({state: 'filling'});
  assert.equal(pipelineStage(row(saved)), 'filling');
});

test('A265: once the reopened page is handed over again, nothing calls it reopening', async () => {
  const {store} = await restarted({state: 'needs_user_handoff', manualOverride: true, reason: 'incomplete_or_uncertain'});
  const back = await store.restore(url, session).then(() => store.handoff(url, session, 'browser_session_unavailable'));
  assert.equal(back.reopeningNeeds, false);
});
