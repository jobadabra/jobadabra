"""After a move to our servers: does anything still write to Notion (a Mac left open, or an older version)? Counts the pages changed or added since the move's last reading.

Invariant: Notion is only asked, never written. "Nothing changed" (0) is never said of what cannot be seen: where a page showed something kept elsewhere (a page or table
inside it, a synced copy), an edit there leaves its own last edit as it was, so with no other change the answer is "not known" (2 Jan 2027).
Run: python -m src.stores.move_since <file of stamps>   -> {"changed": n, or null: not known}; exit 3 with {"refused": true} when Notion refuses us. Guard: tests/unit/stores/test_store_move_since.py.
"""
import json
import os
import sys
import urllib.error
from pathlib import Path

from . import open_stores

STAMPS = 'moving-home-stamps.json'   # {page id: when Notion last changed it}, of the whole last reading (move.py)
BELOW = '_below'   # in the file of stamps: the pages that show what is kept elsewhere; never a page's id
TABLES = ('texts', 'applications', 'matches', 'events', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs')


def changed(stores, before):
    """How many pages Notion holds now that `before` ({page id: last edit}) lacks or knows with another time; None for none seen where some could not be.
    A refused or failed read raises: no count is better than a wrong one."""
    seen = sum(before.get(page) != stamp for table in TABLES for page, stamp in stores.stamps(table).items())
    return seen or (None if before.get(BELOW) else 0)


def main(argv=None):
    path = (sys.argv[1:] if argv is None else argv)[0]
    before = json.loads(Path(path).read_text(encoding='utf-8'))
    try:
        found = changed(open_stores({**os.environ, 'JOBADABRA_STORE': 'notion'}), before)
    except urllib.error.HTTPError as error:
        if error.code not in (401, 403, 404):
            raise
        print(json.dumps({'refused': True}), flush=True)
        return 3
    print(json.dumps({'changed': found}), flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
