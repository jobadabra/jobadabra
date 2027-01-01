// What Focus shows for a set of made-up records: the one list the Mac and the site (jobadabra-web) both read, so a moved account's phone says what the Mac did.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {theirTurn, waitingOnThem} from '../../../renderer/jobs-view.js';
import {focusRows, upNext} from '../../../renderer/suggestions.js';

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const FILE = fileURLToPath(new URL('../../fixtures/phone-focus-cases.json', import.meta.url));

// The real engine (src/focus.py) over each case's records. Whether a note asks to book is the AI's answer: taken from the case.
const MADE = `
import json, sys
from datetime import datetime, timedelta
from src import focus
from src.ai import meanings
data = json.load(open(sys.argv[1], encoding='utf-8'))
now = datetime.fromisoformat(data['now'])
at = lambda hours: (now + timedelta(hours=hours)).isoformat()
meanings.asks_to_book = lambda note: note == 'asks to book'
out = []
for case in data['cases']:
    rows = [{**row, 'next_interview': at(row['nextInterviewInHours']) if 'nextInterviewInHours' in row else ''} for row in case['applications']]
    events = [{'id': str(n), 'app_id': e['app'], 'kind': e['kind'], 'at': at(-e['hoursAgo']), 'note': 'asks to book' if e.get('asksToBook') else '', 'source_id': 'm%d' % n, 'source': 'Gmail'}
              for n, e in enumerate(case['events'])]
    interviews = [{'id': str(n), 'app_id': i['app'], 'at': at(-i['hoursAgo']), 'overall': i.get('overall', '')} for n, i in enumerate(case['interviews'])]
    built = focus.build(rows, events, interviews, target=0, now=now, gmail=True)
    out.append({'items': built['items'], 'turns': built['turns']})
print(json.dumps(out))
`;

test('the shared cases: what is your move, what waits on them, what is suggested', () => {
  const {cases} = JSON.parse(readFileSync(FILE, 'utf8'));
  const home = mkdtempSync(path.join(tmpdir(), 'focus-cases-'));
  let run;
  try {
    run = spawnSync(process.env.JOBADABRA_CHECK_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-c', MADE, FILE],
      {timeout: 60000, cwd: ROOT, encoding: 'utf8', env: {...process.env, TZ: 'UTC', JOBADABRA_DATA_DIR: home, CONFIG_DIR: home, PYTHONUTF8: '1'}});
  } finally {
    rmSync(home, {recursive: true, force: true});
  }
  assert.equal(run.status, 0, String(run.error || run.stderr));
  const built = JSON.parse(run.stdout);
  cases.forEach(({name, applications, expect}, n) => {
    const {items, turns} = built[n];
    const app = one => one.page_id || one.item?.page_id;
    const jobs = applications.map(row => ({url: row.url, page_id: row.id, stage: row.stage, company: row.company, title: row.title}));
    // The two tabs leave out only the conversations of Your move and "Still interested?" (renderer/pages/focus-waiting.js renderWaiting).
    const listed = [...upNext(items), ...items.filter(one => one.kind === 'still')];
    const got = {
      move: [...upNext(items).map(one => [app(one), one.kind]), ...theirTurn(jobs, listed, turns).map(job => [job.page_id, 'their_turn'])],
      waiting: waitingOnThem(jobs, listed, turns).map(job => job.page_id),
      suggestions: focusRows([], items).map(row => [app(row), row.item.kind]),
    };
    assert.deepEqual(got, expect, name);
  });
});
