"""After a move to our servers: the jobs Notion holds as sent that the account does not are marked sent on the account. Forward only: nothing is ever marked not sent.

Why (2 Jan 2027): the one check reads the jobs once; an application marked in Notion after that (another computer, by hand) stayed behind, and could be sent a second time.
Invariant: Notion is only read. Run: python -m src.stores.move_sent -> {"brought": n}. Guard: tests/unit/stores/test_store_move_sent_look.py.
"""
import json
import os

from . import move_fit, open_stores
from ..notion.ledger import OUTCOME_STAGES

# What a job the account lacks is made of; the rest of its record stayed in Notion.
KEPT = ('id', 'url', 'title', 'company', 'location', 'work_mode', 'stage', 'applied_on', 'created_at')


def bring(notion, account):
    """`notion`, `account`: the two stores' applications. -> how many jobs were marked or added on the account."""
    brought = 0
    for row in map(move_fit.exact, getattr(notion, 'listed', notion.list)()):
        stage, applied = row.get('stage') or '', row.get('applied_on') or ''
        if stage not in OUTCOME_STAGES and not applied:
            continue
        here = account.by_id(row['id']) or (account.get(row['url']) if row.get('url') else None)
        stage = stage if stage in OUTCOME_STAGES else 'Applied'
        if here is None:
            account.put({**{name: row[name] for name in KEPT if row.get(name)}, 'stage': stage})
            brought += 1
            continue
        change = {} if here.get('stage') in OUTCOME_STAGES else {'stage': stage}
        if applied and not here.get('applied_on'):
            change['applied_on'] = applied
        if change:
            account.update(here['id'], change)
            brought += 1
    return brought


def main():
    notion, account = open_stores({**os.environ, 'JOBADABRA_STORE': 'notion'}), open_stores({**os.environ, 'JOBADABRA_STORE': 'server'})
    print(json.dumps({'brought': bring(notion.applications, account.applications)}), flush=True)


if __name__ == '__main__':
    main()
