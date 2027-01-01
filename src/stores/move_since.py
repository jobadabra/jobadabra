"""After a move to our servers: does anything still write to Notion (a Mac left open, or an older version)? Counts the pages changed or added since the move's last reading.

Invariant: Notion is only asked, never written. A page kept inside the Profile or answers page has its own last edit, which is not asked for.
Run: python -m src.stores.move_since <file of stamps>   -> {"changed": n}. Guard: tests/unit/stores/test_store_move_since.py.
"""
import json
import os
import sys
from pathlib import Path

from . import open_stores

STAMPS = 'moving-home-stamps.json'   # {page id: when Notion last changed it}, of the whole last reading (move.py)
TABLES = ('texts', 'applications', 'matches', 'events', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs')


def changed(stores, before):
    """How many pages Notion holds now that `before` ({page id: last edit}) lacks or knows with another time. A refused or failed read raises: no count is better than a wrong one."""
    return sum(before.get(page) != stamp for table in TABLES for page, stamp in stores.stamps(table).items())


def main(argv=None):
    path = (sys.argv[1:] if argv is None else argv)[0]
    before = json.loads(Path(path).read_text(encoding='utf-8'))
    print(json.dumps({'changed': changed(open_stores({**os.environ, 'JOBADABRA_STORE': 'notion'}), before)}), flush=True)


if __name__ == '__main__':
    main()
