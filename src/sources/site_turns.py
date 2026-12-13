"""Whose turn it is in the employer sites' read: when each site was last tried (table feed_turns in the job cache), so every site is reached over the runs.
Owner, 14 Dec 2026 ("10 best every run", ledger L06): the BEST sites of the ranking are read every run; the rest of the read goes to the sites unread longest,
never tried first. Why: the best 40 were always first, and a run that read 39 read the same 39 for ever while 2,200 sites waited.
A site that was tried counts whether it answered, failed or was still open at the cut: a broken or hanging one goes to the back and gets its next turn like the
others. Not tied to the search: after a Strategy change the order goes on. Used by src/sources/feed_scan.py and read_ahead.py. Tests: tests/unit/sources/test_site_turns.py."""
from ..press import budget, rank
from . import late_reads

BEST = budget.value('site_turns.BEST')   # the best sites read every run (owner, 14 Dec 2026)
BEST_FRESH_HOURS = budget.value('site_turns.BEST_FRESH_HOURS')   # they are read again after this long, not after feed_facts.FRESH_HOURS, so a search every 4 hours reads them each time
TABLE = 'CREATE TABLE IF NOT EXISTS feed_turns (board TEXT PRIMARY KEY, tried_at TEXT NOT NULL)'


def load(db, facts=()):
    """{board: when it was last tried, ISO}. facts (feed_facts.load): the reads kept before this table existed."""
    db.execute(TABLE)
    tried = {board: fact['read_at'] for board, fact in dict(facts).items()}
    for board, at in db.execute('SELECT board, tried_at FROM feed_turns'):
        tried[board] = max(at, tried.get(board, ''))
    return tried


def mark(db, boards, now):
    """These sites were tried at `now` (ISO): their next turn comes after every site tried before."""
    with db:
        db.execute(TABLE)
        db.executemany('INSERT INTO feed_turns VALUES (?, ?) ON CONFLICT(board) DO UPDATE SET tried_at = excluded.tried_at', [(board, now) for board in boards])


def order(ranked, key, tried):
    """The sites in read order: the BEST first ones as ranked, then those whose answer was already fetched after the last run (no request), then the ones
    unread longest; equals stay as ranked."""
    best, rest = list(ranked[:BEST]), list(ranked[BEST:])
    fetched = {key(source) for source in rest if late_reads.has('employer', key(source))}
    return best + rank.sources(rest, rank.already_fetched(fetched, key), rank.unread_longest(tried, key))
