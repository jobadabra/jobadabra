"""What a move (move.py) does besides when one side is the account's store (server.py).

- The posting's text: a match field only the account holds (base.ACCOUNT_MATCH_FIELDS). It goes along from this computer's own job data, and back it is dropped.
- A copy with no job in it never takes the place of a home that has some (`instead_of_a_home`), whatever made it empty.
- How many rows the account must say it holds before it is committed (`counts`).
Guard: tests/unit/stores/test_store_move_account.py.
"""
import contextlib
import hashlib
import json
import shutil
import sqlite3
import uuid
from pathlib import Path

from . import base, sqlite
from .server_files import POSTING_MAX

COUNTED = ('applications', 'sections', 'matches', 'events', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs')


def is_account(stores):
    """Whether these stores are the account's on our servers (src/stores/server.py), which keeps a queue and needs its own reading and finishing."""
    return hasattr(stores, 'sync')


def records_here(data, account='', own_only=False):
    """How many jobs and matches are in the home on this computer. `account`: the move's, whose copy that is. Without one, every database under `data` counts: this
    computer's own store and each account's copy. One that cannot be read counts as holding some."""
    own = Path(data) / 'account' / hashlib.sha256(account.encode()).hexdigest()[:16] / 'tracker.sqlite'
    found = 0
    for file in ([own] if account else [Path(data) / 'tracker.sqlite', *([] if own_only else sorted(Path(data).glob('account/*/tracker.sqlite')))]):
        if not file.is_file():
            continue
        try:
            with contextlib.closing(sqlite3.connect(f'{file.resolve().as_uri()}?mode=ro', uri=True)) as db:
                tables = {name for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
                found += sum(db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0] for table in ('applications', 'matches') if table in tables)
        except sqlite3.Error:
            found += 1
    return found


def instead_of_a_home(done, data, account='', own_only=False):
    """A move's answer, or a refusal ('empty') when its whole copy holds no job while the home on this computer does (records_here).

    Why (1 Jan 2027, Scout feed coverage and the Coordinator): with another account signed in, both sides of a move were empty and the same, and the empty copy took the place of the person's data."""
    if not done['ok'] or done['counts']['applications'] or done['counts']['matches'] or not records_here(data, account, own_only):
        return done
    return {'ok': False, 'why': 'empty'}


def postings(jobs_db):
    """{url_key: text} from this computer's job data; {} when there is none, or none was written yet. Only read: a missing file is not made."""
    if not Path(jobs_db).is_file():
        return {}
    with contextlib.closing(sqlite3.connect(f'{Path(jobs_db).resolve().as_uri()}?mode=ro', uri=True)) as db:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'jobs'").fetchone():
            return {}   # the file is made before its first job is written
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


def sent_ones(target):
    """The ids of jobs the source no longer has and the account would not delete, as it holds a send record of them: they stay there, and the move names them. Its refusal is taken off
    the list of refused changes, where it would stop the move (Sync.settle)."""
    sync, found = target.sync, set()
    for row in sync.db.execute('SELECT seq, op, answer FROM sync_aside').fetchall():
        op = json.loads(row['op'])
        if op.get('delete') and op.get('table') == 'applications' and json.loads(row['answer']).get('why') == 'sent':
            found.add(op['_at'][1])
            with sync.db:
                sync.db.execute('DELETE FROM sync_aside WHERE seq = ?', (row['seq'],))
    return found


@contextlib.contextmanager
def apart(live):
    """The account as the source, read into a cache of its own. Why (Scout feed coverage, 1 Jan 2027): read through `live`, the one the app shows and writes, it was emptied first:
    with the connection gone just then the person had no data, and what they wrote in that moment was deleted. `live` only sends what waits and takes in what is new (level)."""
    from . import server   # it imports what imports this module
    folder = live.sync.folder / 'read-for-a-move'
    shutil.rmtree(folder, ignore_errors=True)   # one cut off left it
    reading = server.open_store({'JOBADABRA_DATA_DIR': str(folder)}, site=live.sync.site)
    try:
        yield reading
    finally:
        reading.sync.db.close()
        shutil.rmtree(folder, ignore_errors=True)


def level(live, reading):
    """Before each comparison: what was written here goes up first, then `reading` is the account as it is now. Raises, with `live` whole, when either cannot be done."""
    from . import move_own, server
    live.sync.settle()
    if not live.sync.refresh():
        raise server.NotSettled('the account could not be read')
    move_own.job_files_down(live)
    reading.sync.reload()
    shutil.rmtree(reading.sync.folder / 'files', ignore_errors=True)   # an earlier round's: one may be gone since
    for app in reading.applications.list():   # those of this computer, also one too large for the account
        for name, body, kind in move_own.files_here(live, app['id']):
            sqlite.Applications.attach(reading.sync.stores.applications, app['id'], name, body, kind)
    move_own.job_files_down(reading)


def cache_only(env):
    """This computer's copy of the account as a store of its own, with no account behind it: what waits to be sent is in it, and nothing is asked or sent."""
    from . import server
    return sqlite.open_store(server.cache_env(env))


def counts(stores):
    """{table: live rows} as the cache read them from the account, the files as the account lists them."""
    db = stores.sync.db
    live = {table: db.execute("SELECT COUNT(*) FROM sync_seen WHERE tbl = ? AND data IS NOT NULL", (table,)).fetchone()[0] for table in (*COUNTED, 'texts')}
    return {**live, 'files': len(stores.files.every())}
