"""Between the cache's tables and the account's changes (src/stores/server.py Sync): a row read out for the queue, a text read from its file, a change written in, and
emptying the cache. Nothing here calls the site.

Guarded by tests/unit/stores/test_store_server.py and test_store_server_absent.py.
"""
import json

from . import base, server_jobfiles, sqlite
from .locked import writing
from .server_aside import JOINED

# The cache's tables that go to the account: table -> the column a row is known by. `files` go by their own route (server_files.py).
KEYS = {'applications': 'id', 'events': 'id', 'matches': 'url_key', 'interviews': 'id', 'insights': 'id', 'employers': 'id',
        'agent_runs': 'id', 'cron_runs': 'id', 'settings': 'id'}
ARCHIVABLE = ('events', 'interviews')
NAMED = tuple(table for table, column in KEYS.items() if column == 'id' and table != 'settings')   # records known by an id of their own


class Cache:
    """Part of Sync, which gives `db`, `stores`, `folder`, `queue`, `_seen`, `_mark` and `_unnoted`."""

    def _current(self, table, key):
        """The row as the account should hold it, or None when it is gone (an archived event or interview counts as gone)."""
        if table == 'sections':
            app_id, name = key.split(JOINED, 1)
            found = self.db.execute('SELECT markdown FROM sections WHERE app_id = ? AND name = ?', (app_id, name)).fetchone()
            return {'app_id': app_id, 'name': name, 'markdown': found['markdown']} if found else None
        archived = ' AND archived = 0' if table in ARCHIVABLE else ''
        found = self.db.execute(f'SELECT data FROM {table} WHERE {KEYS[table]} = ?{archived}', (key,)).fetchone()
        return json.loads(found['data']) if found else None

    def home(self):
        """Whether this copy is still where it was opened. An engine left open on a folder since moved or deleted holds nothing of the person's to send."""
        return (self.folder / 'tracker.sqlite').is_file()

    def _text(self, name):
        """-> a text's words ('' for one never written), or None when nothing may be concluded from its file. Why (2 Jan 2027): after a move the account is the only copy, and a
        missing file, or one a power cut left empty, was sent as an emptied text. Only the app's own set('') empties one; a missing or otherwise empty file is written back
        from what the account was last seen to hold; one that cannot be read is left."""
        path = self.stores.texts.path(name)
        try:
            if path.is_file():
                text = path.read_text(encoding='utf-8')
                if text or self._mark(f'emptied:{name}', False):
                    return text
            held = self._seen('texts', name)[2]
            if held is None:
                return ''
            if held.get('markdown') and not (path.is_file() and path.stat().st_size):   # still as read: an edit saved meanwhile stays
                sqlite.Texts.set(self.stores.texts, name, held['markdown'])
        except (OSError, ValueError):
            pass
        return None

    def collect(self):
        """Turns the noted rows into queued changes, in the order each was first touched, and each text whose file differs: the window writes those files itself."""
        if not self.home():
            return
        with writing(self.db):
            for name in base.TEXTS:
                text = self._text(name)
                if text is None:
                    continue
                if text or self._seen('texts', name)[2] is not None:
                    self.queue('texts', name, {'markdown': text})
            noted = self.db.execute('SELECT MIN(seq) AS first, tbl, key FROM sync_dirty GROUP BY tbl, key ORDER BY first').fetchall()
            for row in noted:
                self.queue(row['tbl'], row['key'], self._current(row['tbl'], row['key']))
            self.db.execute('DELETE FROM sync_dirty')

    def _empty(self):
        self.read_whole = None
        with self.db, self._unnoted():
            for table in (*KEYS, 'sections', 'sync_queue', 'sync_aside', 'sync_seen', 'sync_dirty', 'sync_mark', *server_jobfiles.TABLES):
                self.db.execute(f'DELETE FROM {table}')
        for name in base.TEXTS:
            self.stores.texts.path(name).unlink(missing_ok=True)

    def _key(self, change):
        """What the cache knows a change's row by; '' for a deletion of something never held here."""
        table, data = change['table'], change['data']
        found = self.db.execute('SELECT key FROM sync_seen WHERE tbl = ? AND id = ?', (table, change['id'])).fetchone()
        if found:
            return found['key']
        if change['deleted']:
            return ''
        if table == 'sections':
            return data['app_id'] + JOINED + data['name']
        return base.row_key({**data, 'id': change['id']}) if table == 'matches' else change['id']

    def _whole(self, table, data, record_id):
        """The site keeps no empty field of a new row, so its row may lack some of ours. A section with nothing under its heading arrives without its text. A record our
        server made (a phone's Save) has its id beside it, not in it."""
        if table in NAMED:
            data = {**data, 'id': record_id}
        if table == 'sections':
            data = {'markdown': '', **data}
        return {**dict.fromkeys(getattr(getattr(self.stores, table, None), 'fields', ()), ''), **data}

    def _drop_nameless(self):
        """Removes rows this copy filed without an id and marks the account to be read again from the start, which brings them back under their own.
        Why (2 Jan 2027, the owner's Mac): a job Saved on the iPhone was filed under '', where the next one replaced it and no change of it was taken by the site."""
        with self.db, self._unnoted():
            if sum(self.db.execute(f"DELETE FROM {table} WHERE id = ''").rowcount for table in NAMED):
                self._set_mark('upto', 0)

    def _apply(self, table, key, data):
        if table == 'texts':
            self.stores.texts.set(key, (data or {}).get('markdown', ''))
        elif table == 'sections':
            app_id, name = key.split(JOINED, 1)
            with self.db:
                self.db.execute('DELETE FROM sections WHERE app_id = ? AND name = ?', (app_id, name))
                if data is not None:
                    self.db.execute('INSERT INTO sections (app_id, name, markdown) VALUES (?, ?, ?)', (app_id, name, data['markdown']))
        elif data is None:
            with self.db:
                self.db.execute(f'DELETE FROM {table} WHERE {KEYS[table]} = ?', (key,))
        elif table == 'matches':
            self.stores.matches._write(key, data)
        elif table == 'settings':
            with self.db:
                kept = {name: value for name, value in data.items() if value is not None}
                self.db.execute('INSERT INTO settings (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data',
                                (key, json.dumps(kept, ensure_ascii=False)))
        else:
            getattr(self.stores, table)._write(data)
