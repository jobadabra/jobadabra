// J: a form our server filled is cancelled and the same job is filled there again: the earlier Stop never stops the new run (A272).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {HOUR, job, rig, url} from './cloud-runs-rig.js';

test('J: Cancel a form from our servers, fill the job there again: the new run stays alive (23 Dec 2026, a run stopped one second after it was handed over)', async () => {
  const r = rig({jobs: {apply: [job(1)]}});
  r.site.strict = true;   // the real site: a Stop takes whatever run holds the job, and answers 404 when none does
  await r.runs.one(url(1), false, r.jobs.apply);
  Object.assign(r.site.start('fill', ['prepared']), {state: 'finished'});
  r.now += HOUR;
  await r.runs.back({all: true});
  const [session] = [...r.records.keys()];
  await r.runs.stopFor(session);
  await r.store.handoff(url(1), session, '', 'cancelled');
  r.records.delete(session);
  assert.deepEqual(await r.runs.one(url(1), false, r.jobs.apply), {ok: true});
  await r.runs.back();
  const queued = [...r.site.runs.values()].filter(row => row.state === 'queued').flatMap(row => row.jobs.map(each => each.job));
  assert.deepEqual([r.site.stopped, queued], [['J1'], ['J1']]);
});
