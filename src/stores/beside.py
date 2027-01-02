"""The run's store for a thread beside the run's own (the waiting jobs scored while the search reads, src/daily_search_scoring.py; the person's added boards,
src/sources/added_boards.py; the run row's heartbeat, src/run_log.py). A SQLite connection belongs to the thread that opened it (sqlite3's check_same_thread),
so on this Mac's store the thread gets a connection of its own to the same tracker file (`matches`, `employers` and `cron_runs` are replaced), and on an
account moved to our servers the whole store again over its own connection to the cache, which notes and sends its writes as the run's does. Notion and the
memory store hold nothing bound to a thread and are shared as they are.
Why (3 Jan 2027, JOBADABRA-APP-7V): 'server' was not asked for here, so after a move the boards thread got the run's connection and read nothing.
Tests: tests/unit/stores/test_store_beside.py, test_store_beside_server.py."""
import contextlib
import dataclasses


def opener(stores):
    """Called in the run's thread (it reads the tracker file's path from the run's own connection there): a context manager to enter in the
    other thread, which yields the store to use in it and closes what it opened when it ends."""
    path = _tracker_file(stores)
    again = getattr(stores, 'again', None) if stores.name == 'server' else None

    @contextlib.contextmanager
    def here():
        if again is not None:
            mine = again()
            try:
                yield mine
            finally:
                mine.sync.db.close()
            return
        if path is None:
            yield stores
            return
        from . import sqlite
        db = sqlite.connect(path)
        try:
            yield dataclasses.replace(stores, matches=sqlite.Matches(db), employers=sqlite.Employers(db), cron_runs=sqlite.CronRuns(db))
        finally:
            db.close()
    return here


def _tracker_file(stores):
    """The SQLite store's file, None on any other store (or one in memory, a test's: shared, as it has no file to open again)."""
    db = getattr(stores.matches, 'db', None) if stores.name == 'sqlite' else None
    if db is None:
        return None
    return db.execute('PRAGMA database_list').fetchone()[2] or None
