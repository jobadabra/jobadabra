"""What a signed-out computer keeps of the account's cache (src/stores/server.py): nothing it was sent, everything it had not sent yet.

Guarded by tests/unit/stores/test_store_server_signed_out.py.
"""
from . import base


def drop_copy(sync, tables):
    """The copy of the account's data goes, once. What was not sent stays in the queue and goes only when the same account (this cache is that account's
    own) signs in again, which also reads everything anew."""
    sync.signed_out = True
    if sync._mark('out', False):
        return
    sync.collect()
    with sync.db, sync._unnoted():
        for table in tables:
            sync.db.execute(f'DELETE FROM {table}')
        sync.db.execute('UPDATE sync_seen SET data = NULL')
        sync._set_mark('upto', 0)
        sync._set_mark('out', True)
    for name in base.TEXTS:
        sync.stores.texts.path(name).unlink(missing_ok=True)
