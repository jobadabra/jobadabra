// Guard: safety — a posting whose check found it closed is never picked, prepared, tailored or sent by any picker (Apply batch, schedule, job check, Tailor top matches).
// Why (17 Dec 2026, owner's 10-job batch): an Amazon posting marked "Not open any more" was prepared first; startable() never read the check's posting_gone mark.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {pack} from '../../../lib/apply-readiness.js';
import {pick, pickMissing, pickUntailored} from '../../../lib/apply.js';
import {mayTake} from '../../../lib/scheduled-apply.js';
import {pickForTriage} from '../../../renderer/apply-triage-pick.js';
import {closedPosting, startable} from '../../../renderer/open-to-apply.js';

const here = path.dirname(fileURLToPath(import.meta.url)), desktop = path.resolve(here, '../../..');
const GONE = {unreadable: true, why: 'posting_gone'};
const job = (code, extra = {}) => ({code, url: `https://jobs.example.com/${code}`, title: `Role ${code}`, status: 'saved', fit: 80, posted_at: '2026-12-01', ...extra});
const closedStored = job('closed', {fit: 99, kit: {id: 'k1'}, apply_readiness: pack(GONE, {posted: '2026-12-01'})});
const closedHeld = job('held', {fit: 98, kit: {id: 'k2'}, check: GONE});
const openOne = job('open', {kit: {id: 'k3'}});
const JOBS = [closedStored, closedHeld, openOne];

test('closedPosting reads the held check, else the stored one, and a check of another posting does not count', () => {
  assert.equal(closedPosting(closedStored), true);
  assert.equal(closedPosting(closedHeld), true);
  assert.equal(closedPosting(openOne), false);
  assert.equal(closedPosting({...closedStored, posted_at: '2026-12-10'}), false, 'reposted: checked again, not refused on an old check');
  assert.equal(startable(closedStored, {allowIneligible: true}), false, 'allowing not-eligible jobs never lets a closed one through');
});

test('every picker leaves a closed posting out, even ranked first by fit', () => {
  const codes = list => list.map(item => item.code);
  assert.deepEqual(codes(pick(JOBS, 10)), ['open'], 'Apply batch: jobs with a kit');
  assert.deepEqual(codes(pickMissing(JOBS.map(({kit, ...rest}) => rest), 10)), ['open'], 'Apply batch: jobs it drafts first');
  assert.deepEqual(codes(pickUntailored(JOBS, 10)), ['open'], 'Tailor CVs for top matches');
  assert.deepEqual(codes(mayTake(JOBS)), ['open'], 'Apply for me (schedule)');
  assert.deepEqual(codes(pickForTriage(JOBS)), ['open'], 'the job check');
});

test('no code picks jobs with openToApply alone: startable (with closedPosting) is the one rule', () => {
  // Every file of the app, the extension and app-core that calls openToApply(, whatever the shape of the call. Only these may: the rule's own file, and
  // Ready to send's grouping (renderer/ready-groups.js), which shows a closed posting as such rather than picking it.
  const ALLOWED = new Set(['desktop/renderer/open-to-apply.js', 'desktop/renderer/ready-groups.js']);
  const root = path.resolve(desktop, '..');
  const callers = execFileSync('git', ['grep', '-l', 'openToApply(', '--', 'desktop/lib', 'desktop/renderer', 'extension', 'app-core'], {cwd: root, encoding: 'utf8'}).split('\n').filter(Boolean);
  assert.deepEqual(callers.filter(file => !ALLOWED.has(file)), [], 'pick with startable(), which also refuses a closed posting');
});
