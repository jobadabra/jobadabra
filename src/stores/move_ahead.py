"""Reads Notion before the move, so that the move itself reads only what changed since (FASTER-MOVE-BACKGROUND.md, part 1). Nothing starts it yet.

Invariants: the source is only read; no store is written, ours or Notion's. What was read goes to a folder of its own, never the move's, so it is never taken for a half move;
the move takes it at Start (move.py `--ahead`) and reads again every page changed since, as it does for a move that stopped. One request at a time, about a second apart, so
the app stays quick. Job pages, the texts and the CVs are left for the move: of a job's page only a fingerprint is saved, and the move would read it again anyway.
Run: python -m src.stores.move_ahead --folder <folder>. Guard: tests/unit/stores/test_store_move_ahead.py.
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path

from .. import sign_of_life
from . import move, move_known, open_stores

APART_S = 1.0   # between two requests


def _apart(tracker, seconds, clock=time.monotonic, sleep=time.sleep):
    """`tracker`'s requests at least `seconds` apart."""
    real, last = tracker._request, [None]

    def request(*args, **how):
        if last[0] is not None and (wait := last[0] + seconds - clock()) > 0:
            sleep(wait)
        last[0] = clock()
        return real(*args, **how)
    tracker._request = request


def read(source, folder, report=move._silent, apart=APART_S):
    """Reads what the move would, and keeps it in `folder` as it goes. A later run goes on from it. -> {ok: True, pages: how many are remembered}."""
    source.at_once = 1
    tracker = getattr(getattr(source, 'applications', None), 'tracker', None)
    if tracker is not None and apart:
        _apart(tracker, apart)
    folder.mkdir(parents=True, exist_ok=True)
    file = folder / move.READ
    reading = move.Reading(source, move_known.load(file), report=report)
    reading.known.part = lambda found: move_known.save(file, found)
    for entity in move.ENTITIES:
        if entity not in ('applications', 'texts'):
            reading.rows(entity)
    move_known.save(file, reading.known)   # whole: pages deleted since an earlier run are gone from it
    return {'ok': True, 'pages': len(reading.known.now)}


def main(argv=None):
    parser = argparse.ArgumentParser(description='Read Notion ahead of the move. Nothing is written but what was read, to the folder.')
    parser.add_argument('--folder', required=True)
    args = parser.parse_args(argv)
    with sign_of_life.said():
        done = move._named(lambda: read(open_stores({**os.environ, 'JOBADABRA_STORE': 'notion'}), Path(args.folder), move._print_step))
    print(json.dumps(done), flush=True)
    return 0 if done['ok'] else 3


if __name__ == '__main__':
    sys.exit(main())
