"""The cloud search's memory as rows: jobs.sqlite and the small files in data/ turned into rows for the account's database, and back.

Why (1 Jan 2027, the owner's one live database): the search's memory travelled as one file that outgrew what our server keeps.
Invariants: dump then build gives back what the engine wrote, row for row; one seen job is one row (`seen_jobs`), everything else is (kind, key) (`search_memory`).
Never here: tracker.sqlite (the person's records have their own tables) and what is downloaded again (hosted_state.REFETCHED). Tests: tests/unit/engine/test_hosted_rows.py."""
import base64
import hashlib
import json
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta, timezone

from . import jobs_file
from .ai.insights_data import GOOD_FIT
from .ai.place_triage import norm
from .hosted_state import JOBS, REFETCHED
from .store import NOT_OPEN

SEEN, MEMORY = 'seen_jobs', 'search_memory'
AGE_DAYS = 56   # a job no source has shown for this long, that nobody acted on, is forgotten (8 weeks: proposed, not measured)
NEVER = ('tracker.sqlite', 'reports')
SHARDS = 32


def _shard(key):
    """Why (1 Jan 2027): every search marks every job it meets as seen, so with the date inside a job's row each run rewrote them all (about 48 MB per 10,000 jobs,
    measured on made-up data). The dates travel apart, in SHARDS small rows."""
    return f'{int(hashlib.sha256(key.encode()).hexdigest()[:4], 16) % SHARDS:02d}'


def _packed(value):
    """`value` made safe for JSON (bytes become base64)."""
    return {'b64': base64.b64encode(value).decode()} if isinstance(value, bytes) else value


def _unpacked(value):
    """The inverse of _packed."""
    return base64.b64decode(value['b64']) if isinstance(value, dict) else value


def _text(data):
    """`data` as JSON with a stable order, to compare rows."""
    return json.dumps(data, ensure_ascii=False, sort_keys=True)


def _rows(db, table):
    """Every row of `table` in the open database, as dicts."""
    return [{column: _packed(row[column]) for column in row.keys()} for row in db.execute(f'SELECT * FROM "{table}"')]


def _key(db, table, row):
    """What names a row: its primary key, or a hash of the whole row for a table with none."""
    primary = [c[1] for c in sorted(db.execute(f'PRAGMA table_info("{table}")'), key=lambda c: c[5]) if c[5]]
    return _text([row[c] for c in primary]) if primary else hashlib.sha256(_text(row).encode()).hexdigest()


def _untouched(job, applications):
    """A job nobody acted on and nobody brought: closed, its posting text is not kept (the rule of the state file's trim), and unseen for AGE_DAYS it is forgotten,
    open or closed. Meeting it again costs one more score; one that was a match is not mailed again, its match record stays."""
    mine = any(a.get('status') not in ('unreviewed', 'dismissed') for a in applications)
    return not mine and job.get('notes') != 'imported'


def _placed_plainly(data):
    """The locations the search has placed outright (data/place_triage.json, every search they were asked for): for these, nothing reads the posting text again.
    One not there, placed as naming no town ('out:vague') or a plain 'out' (not asked about that yet) keeps its text: src/ai/place_triage.py may
    still read the job's place from it (its hash)."""
    try:
        found = json.loads((data / 'place_triage.json').read_text())
    except (OSError, ValueError):
        return set()
    verdicts = {}
    for kept in found.values():
        for place, verdict in kept.items():
            verdicts.setdefault(place, []).append(str(verdict))
    return {place for place, said in verdicts.items() if not any(one == 'out' or 'vague' in one for one in said)}


def _to_be_read(kept):
    """Whether a scored job's posting facts are still to be read from its text: a good fit with none yet (src/ai/good_fits.py reads those a run later)."""
    good = any((json.loads(score['data_json']).get('score') or 0) >= GOOD_FIT for score in kept.get('scores', []))
    return good and 'enrichments' not in kept


def _database(path, rows, now, plainly):
    """Adds one SQLite file's tables to `rows` as memory rows; `now` ages jobs out, `plainly` drops the text of plainly placed scored jobs."""
    cutoff = (now - timedelta(days=AGE_DAYS)).isoformat(timespec='seconds')
    with closing(sqlite3.connect(path, timeout=10)) as db:
        db.row_factory = sqlite3.Row
        schema = db.execute("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").fetchall()
        tables = [name for kind, name, _ in schema if kind == 'table']
        for kind, name, sql in schema:
            rows[MEMORY, 'schema', name] = {'type': kind, 'sql': sql}
        by_job = {}   # table -> job id -> its rows: they travel in that job's one row
        for name in tables:
            if name != 'jobs' and 'job_id' in {c[1] for c in db.execute(f'PRAGMA table_info("{name}")')}:
                for row in _rows(db, name):
                    by_job.setdefault(row['job_id'], {}).setdefault(name, []).append(row)
        jobs = _rows(db, 'jobs') if 'jobs' in tables else []
        for job in jobs:
            kept = by_job.pop(job['id'], {})
            untouched = _untouched(job, kept.get('applications', []))
            if untouched and (job.get('last_seen_at') or '') < cutoff:
                continue
            gone = untouched and job.get('state') in NOT_OPEN
            # Why (Coordinator, 1 Jan 2027): posting text was nearly all of the size. A scored job is not scored again, so its text goes: 1 = read again if it
            # reopens, 2 = never read again for the search (describe.backfill).
            done = 'scores' in kept and norm(job.get('location')) in plainly and not _to_be_read(kept)
            if job.get('description') is not None and 'text_trimmed' in job and (gone or done):
                job = {**job, 'description': None, 'text_trimmed': 1 if gone else 2}
            key = job['canonical_key']
            rows.setdefault((MEMORY, 'last_seen', _shard(key)), {})[key] = job['last_seen_at']
            rows[SEEN, '', key] = {'jobs': {column: value for column, value in job.items() if column != 'last_seen_at'}, **kept}
        for name in tables:
            if name == 'jobs':
                continue
            per_job = 'job_id' in {c[1] for c in db.execute(f'PRAGMA table_info("{name}")')}
            for row in _rows(db, name):
                if not per_job or row['job_id'] is None:
                    rows[MEMORY, name, _key(db, name, row)] = row


def dump(folder, now=None):
    """-> {(table, kind, key): data} for everything the next run must remember."""
    data = folder / 'data'
    rows = {}
    if not data.exists():
        return rows
    jobs_file.checkpoint(data)
    for path in sorted(data.rglob('*')):
        name = path.relative_to(data).as_posix()
        top = name.split('/')[0]
        if not path.is_file() or top in NEVER or f'data/{top}' in REFETCHED or name.startswith(JOBS) or name.endswith(('-wal', '-shm')):
            continue
        rows[MEMORY, 'file', name] = {'b64': base64.b64encode(path.read_bytes()).decode()}
    if (data / JOBS).exists():
        _database(data / JOBS, rows, now or datetime.now(timezone.utc), _placed_plainly(data))
    return rows


def _insert(db, table, row):
    """Inserts the dict `row` into `table`."""
    columns = ', '.join(f'"{c}"' for c in row)
    db.execute(f'INSERT OR REPLACE INTO "{table}" ({columns}) VALUES ({", ".join("?" * len(row))})', [_unpacked(v) for v in row.values()])


def build(folder, rows):
    """The same data/ again, from rows, in an empty folder."""
    data = folder / 'data'
    data.mkdir(parents=True, exist_ok=True)
    schema = {key: value for (table, kind, key), value in rows.items() if kind == 'schema'}
    for (table, kind, key), value in rows.items():
        if kind == 'file':
            path = data / key
            if not path.resolve().is_relative_to(data.resolve()):
                raise ValueError('a remembered file name leaves the data folder')
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(base64.b64decode(value['b64']))
    if not schema:
        return
    with closing(sqlite3.connect(data / JOBS)) as db:
        for value in sorted(schema.values(), key=lambda v: v['type'] != 'table'):   # tables before their indexes
            db.execute(value['sql'])
        seen = {key: at for (_, kind, _), value in rows.items() if kind == 'last_seen' for key, at in value.items()}
        for (table, kind, key), value in rows.items():
            if table == SEEN:
                value = {**value, 'jobs': {**value['jobs'], 'last_seen_at': seen.get(key) or value['jobs'].get('first_seen_at')}}   # a lost date never stops a run
                for name, found in value.items():
                    for row in (found if isinstance(found, list) else [found]):
                        _insert(db, name, row)
            elif kind not in ('schema', 'file', 'last_seen'):
                _insert(db, kind, value)
        db.commit()


def changes(before, after):
    """The writes that turn `before` into `after`: only rows that differ."""
    ops = [{'table': t, 'kind': k, 'key': key, 'data': data} for (t, k, key), data in after.items() if before.get((t, k, key)) != data]
    return ops + [{'table': t, 'kind': k, 'key': key, 'delete': True} for t, k, key in before if (t, k, key) not in after]
