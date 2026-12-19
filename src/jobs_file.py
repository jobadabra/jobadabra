"""The jobs file (data/jobs.sqlite) in WAL mode, and the data folder's copies with it: one complete file each, never an old log replayed.
Why (19 Dec 2026, run_18565982e843e94a; 14 Dec 2026, run_e7866acb): in SQLite's default journal a write past the page cache locks every reader out until it
commits, and the owner's cloud search died on a plain read (src/sources/feeds.py record) after waiting 30 s. In WAL a read never waits for a write; only two
writers wait for each other, 30 s. WAL is kept in the file, so every other opener of it (src/ai/decide.py, page_reader, page_recipes) follows.
Guarded by tests/unit/engine/test_jobs_wal.py."""
import sqlite3
from pathlib import Path

from .stores.locked import unlocked

WAIT_MS = 30000   # as long as the AI's answers beside it wait (src/ai/decide.py _db)
LOGS = ('-wal', '-shm')


def wal(db):
    """`db`, a connection to the jobs file, waiting up to 30 s for another writer and in WAL mode. -> db."""
    db.execute(f'PRAGMA busy_timeout = {WAIT_MS}')
    unlocked(lambda: db.execute('PRAGMA journal_mode=WAL'), seconds=WAIT_MS / 1000)   # SQLite does not wait while the mode is switched
    return db


def checkpoint(data):
    """Every SQLite file in the `data` folder with its log folded in, before the folder is copied. -> the names whose log is now empty (their -wal and
    -shm may be left out of the copy); a file whose log could not be folded (a reader still on it) keeps its log, and the copy must take it too."""
    folded = set()
    for path in sorted(Path(data).glob('*.sqlite')) if Path(data).is_dir() else []:
        try:
            db = sqlite3.connect(path, timeout=WAIT_MS / 1000)
            try:
                busy = db.execute('PRAGMA wal_checkpoint(TRUNCATE)').fetchone()[0]
            finally:
                db.close()
        except sqlite3.DatabaseError:   # not a database (or not readable as one): copied as it is
            continue
        if not busy:
            folded.add(path.name)
    return folded


def left_out(name, folded):
    """True for the -wal or -shm of a file `checkpoint` folded: the copy leaves it out (an empty log, or the readers' own index)."""
    return any(name.endswith(log) and Path(name[:-len(log)]).name in folded for log in LOGS)


def drop_old_logs(data):
    """Before a copy of the data folder is unpacked over `data`: the logs left there by an earlier run, which SQLite would replay onto the new files."""
    for path in Path(data).glob('*.sqlite*') if Path(data).is_dir() else []:
        if path.name.endswith(LOGS):
            path.unlink(missing_ok=True)
