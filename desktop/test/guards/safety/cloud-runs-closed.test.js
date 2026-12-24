// Guard: safety — a posting our server found closed (lib/cloud-runs.js, A335): without this it comes back to Needs you with no reason, or is picked again by the next scheduled run. Made-up jobs only.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {SLOT, HOUR, url, job, rig} from '../../cloud-runs-rig.js';

// A335 (seen live 24 Dec 2026, via coordinator 27 and hs): our server reported a posting closed (state 'closed') and the app lost it: a named job fell to Needs you with an empty reason, and a
// scheduled one went back into the pool, so the next run could pick the same closed posting. Now it is marked closed (the job's stage Closed, lib/pipeline-commands.js closePosting): out of the schedules,
// out of Needs you, and never picked again.
test('A335: a posting our server found closed is marked closed, never comes back to Needs you and is never picked again', async () => {
  const r = rig({jobs: {apply: [], ready: [job(3), job(4)]}});
  await r.runs.leave('lock');
  r.now = SLOT;
  const row = r.site.start('fill', ['prepared', 'closed']);
  row.state = 'finished';
  for (const each of row.jobs) each.at = new Date(SLOT).toISOString();
  r.now = SLOT + HOUR;
  await r.runs.back({all: true});
  assert.deepEqual(r.closed, [url(4)], 'its stage is Closed');
  assert.ok(!r.again.includes(url(4)), 'never back in the pool');
  assert.deepEqual([...r.records.values()].map(each => each.url), [url(3)], 'only the filled form is in Applying');
});
