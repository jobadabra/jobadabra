"""After a move to our servers: the jobs Notion holds as sent that the account does not are marked sent on the account. Forward only: nothing is ever marked not sent.

Why (2 Jan 2027): the one check reads the jobs once; an application marked in Notion after that (another computer, by hand) stayed behind, and could be sent a second time.
Invariant: Notion is only read. Run: python -m src.stores.move_sent -> {"brought": n}; exit 3 with {"refused": true} when Notion refuses us, 1 with "failed": n when some job
could not be written (the others are). Guard: tests/unit/stores/test_store_move_sent_look.py.
"""
import contextlib
import json
import os
import sys
import urllib.error

from . import move_fit, open_stores
from ..notion.ledger import OUTCOME_STAGES

# What a job the account lacks is made of; the rest of its record stayed in Notion.
KEPT = ('id', 'url', 'title', 'company', 'location', 'work_mode', 'stage', 'applied_on', 'created_at')


def _bring_one(row, account):
    """-> whether this job was marked or added."""
    stage, applied = row.get('stage') or '', row.get('applied_on') or ''
    if stage not in OUTCOME_STAGES and not applied:
        return False
    here = account.by_id(row['id']) or (account.get(row['url']) if row.get('url') else None)
    stage = stage if stage in OUTCOME_STAGES else 'Applied'
    if here is None:
        account.put({**{name: row[name] for name in KEPT if row.get(name)}, 'stage': stage})
        return True
    change = {} if here.get('stage') in OUTCOME_STAGES else {'stage': stage}
    if applied and not here.get('applied_on'):
        change['applied_on'] = applied
    if change:
        account.update(here['id'], change)
    return bool(change)


def bring(notion, account):
    """`notion`, `account`: the two stores' applications. -> {"brought": n}, with "failed": n when some job could not be written."""
    brought = failed = 0
    for row in map(move_fit.exact, getattr(notion, 'listed', notion.list)()):
        try:
            brought += _bring_one(row, account)
        except Exception as error:  # noqa: BLE001 — one job must not keep the others from coming
            failed += 1
            print(f'a sent job could not be written on the account: {type(error).__name__}', file=sys.stderr, flush=True)
    return {'brought': brought, **({'failed': failed} if failed else {})}


@contextlib.contextmanager
def _reading_notion():
    """For the read this run is Notion's, then what it was again. Writes there stay refused: the settings say the data has moved."""
    # Why (2 Jan 2027, 0.9.131): a moved account's run is the server store's, which asks Notion nothing (notion/home.py), so the read this command exists for was refused for good.
    before = os.environ.get('JOBADABRA_STORE')
    os.environ['JOBADABRA_STORE'] = 'notion'
    try:
        yield
    finally:
        if before is None:
            del os.environ['JOBADABRA_STORE']
        else:
            os.environ['JOBADABRA_STORE'] = before


def main():
    notion, account = open_stores({**os.environ, 'JOBADABRA_STORE': 'notion'}), open_stores({**os.environ, 'JOBADABRA_STORE': 'server'})
    try:
        with _reading_notion():
            done = bring(notion.applications, account.applications)
    except urllib.error.HTTPError as error:
        if error.code not in (401, 403, 404):
            raise
        print(json.dumps({'refused': True}), flush=True)
        return 3
    print(json.dumps(done), flush=True)
    return 1 if done.get('failed') else 0


if __name__ == '__main__':
    sys.exit(main())
