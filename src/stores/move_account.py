"""What a move (move.py) does besides when one side is the account's store (server.py).

- The posting's text: a match field only the account holds (base.ACCOUNT_MATCH_FIELDS). It goes along from this computer's own job data, and back it is dropped.
- How many rows the account must say it holds before it is committed (`counts`).
Guard: tests/unit/stores/test_store_move_account.py.
"""
import contextlib
import json
import sqlite3
import uuid
from pathlib import Path

from . import base
from .server_files import POSTING_MAX

COUNTED = ('applications', 'sections', 'matches', 'events', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs')


def is_account(stores):
    """Whether these stores are the account's on our servers (src/stores/server.py), which keeps a queue and needs its own reading and finishing."""
    return hasattr(stores, 'sync')


def postings(jobs_db):
    """{url_key: text} from this computer's job data; {} when there is none. Only read: a missing file is not made."""
    if not Path(jobs_db).is_file():
        return {}
    with contextlib.closing(sqlite3.connect(f'{Path(jobs_db).resolve().as_uri()}?mode=ro', uri=True)) as db:
        return {base.url_key(url): text[:POSTING_MAX] for url, text in db.execute("SELECT url, description FROM jobs WHERE description <> ''")}


def match(row, texts):
    """A match as the target can hold it. `texts`: postings() for the account, None for any other store."""
    kept = {name: value for name, value in row.items() if name not in base.ACCOUNT_MATCH_FIELDS}
    return kept if texts is None else {**kept, 'posting_text': texts.get(base.row_key(row), '')}


def put_refused_aside(stores):
    """Changes the account refused for good, in an earlier try or in use, would stop every move (Sync.settle). They go to a file beside the cache, never away. -> how many."""
    sync = stores.sync
    refused = [json.loads(row['op']) for row in sync.db.execute('SELECT op FROM sync_aside ORDER BY seq')]
    if refused:
        (sync.folder / f'refused-{uuid.uuid4().hex[:8]}.json').write_text(json.dumps(refused, ensure_ascii=False), encoding='utf-8')
        with sync.db:
            sync.db.execute('DELETE FROM sync_aside')
    return len(refused)


def counts(stores):
    """{table: live rows} as the cache read them from the account, the files as the account lists them."""
    db = stores.sync.db
    live = {table: db.execute("SELECT COUNT(*) FROM sync_seen WHERE tbl = ? AND data IS NOT NULL", (table,)).fetchone()[0] for table in (*COUNTED, 'texts')}
    return {**live, 'files': len(stores.files.every())}
