"""Brings the tracker database to the latest layout, safely when several processes open it at once (sqlite.py connect).

Invariants: the write lock is taken first and the version is read again under it, so only the steps still missing run and the version never goes down;
the whole upgrade is one transaction. Guarded by tests/unit/stores/test_store_sqlite_layout.py.
"""
from .locked import unlocked


def _there(db, table, column):
    return any(row[1] == column for row in db.execute(f'PRAGMA table_info({table})'))


def migrate(db, steps, version_of):
    """Runs the steps `db` still lacks. `steps`: sqlite.MIGRATIONS; no step holds a semicolon inside a value. `version_of`: reads its user_version.
    Why (2 Jan 2027): with the version read before the lock, a late second process ran step 2 again after another had reached 3, wrote 2, and every
    later open failed in step 3 ("duplicate column name: original"). A database already left like that has the column: it only takes the number."""
    unlocked(lambda: db.execute('BEGIN IMMEDIATE'))
    try:
        for step in range(version_of(db), len(steps)):
            if not (step == 2 and _there(db, 'files', 'original')):
                for statement in steps[step].split(';'):
                    if statement.strip():
                        db.execute(statement)
            db.execute(f'PRAGMA user_version = {step + 1}')
        unlocked(db.commit)
    except BaseException:
        db.rollback()
        raise
