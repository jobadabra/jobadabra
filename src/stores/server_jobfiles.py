"""A job's files while the account store is the home (src/stores/server.py Sync): attached here at once and sent after the records, or when there is a
connection again; on a computer that lacks the bytes they are fetched the first time they are asked for. Guard: tests/unit/stores/test_store_server_jobfiles.py.
"""
import hashlib
import json
import mimetypes
from pathlib import Path

from . import move_flight, server_files


LAYOUT = """
    CREATE TABLE IF NOT EXISTS sync_files_there (id TEXT PRIMARY KEY, app_id TEXT NOT NULL, name TEXT NOT NULL, sha256 TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_files_rev (id TEXT PRIMARY KEY, rev INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_files_seen (id TEXT PRIMARY KEY, mark TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_files_gone (mark TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS sync_files_waiting (app_id TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY (app_id, name));
"""
TABLES = ('sync_files_there', 'sync_files_rev', 'sync_files_waiting', 'sync_files_seen', 'sync_files_gone')   # emptied when the account begins anew; signing out keeps the marks


def _sha(body):
    return hashlib.sha256(body).hexdigest()


class Waiting:
    """Sync's side: what of the jobs' files the account holds, what still has to go there, and whether the account is on the server at all."""

    @property
    def not_here(self):
        """Kept in the cache: the screen asks in a later run than the one the site said it to."""
        return bool(self._mark('away', False))

    @not_here.setter
    def not_here(self, value):
        with self.db:
            self._set_mark('away', value)

    def _note_file(self, change):
        data = change['data']
        with self.db:
            if change['deleted']:   # a deletion names no file: the name is the one this cache knew the row by, and only that says the account took it away
                self.db.execute('INSERT OR IGNORE INTO sync_files_gone SELECT mark FROM sync_files_seen WHERE id = ?', (change['id'],))
            elif not data.get('app_id'):
                mark = _sha(data['name'].encode('utf-8'))   # no name: this outlives signing out, when the copy of the account's data goes
                self.db.execute('INSERT OR REPLACE INTO sync_files_seen (id, mark) VALUES (?, ?)', (change['id'], mark))
                self.db.execute('DELETE FROM sync_files_gone WHERE mark = ?', (mark,))
            self.db.execute('DELETE FROM sync_files_there WHERE id = ?', (change['id'],))
            self.db.execute('INSERT OR REPLACE INTO sync_files_rev (id, rev) VALUES (?, ?)', (change['id'], change['rev']))
            if not change['deleted']:   # app '' is the person's own: the app's carrying lists them from here (server_files.held)
                self.db.execute('INSERT INTO sync_files_there (id, app_id, name, sha256) VALUES (?, ?, ?, ?)',
                                (change['id'], data.get('app_id', ''), data['name'], data.get('sha256') or ''))

    def _want_sent(self, app_id, name, body):
        if not self.db.execute('SELECT 1 FROM sync_files_there WHERE app_id = ? AND name = ? AND sha256 = ?', (app_id, name, _sha(body))).fetchone():
            with self.db:
                self.db.execute('INSERT OR IGNORE INTO sync_files_waiting (app_id, name) VALUES (?, ?)', (app_id, name))

    def _send_files(self):
        """Sends the waiting files. -> how many still wait. One the site will never take is set aside with the refused changes."""
        from . import server   # its exceptions; it imports this module
        rows = self.db.execute('SELECT app_id, name FROM sync_files_waiting').fetchall() if self.home() else []
        store = self.known_store()

        def send(item):   # on a worker: the site only, never the database. -> (the error or None, what the bytes sent were)
            row, path = item
            sent = None
            try:
                if path.is_file():
                    body = path.read_bytes()
                    sent = _sha(body)
                    self.site.put_file(row['app_id'], row['name'], body, store)
            except OSError as error:
                return error, sent
            return None, sent

        items = ((row, self.stores.applications._folder(row['app_id']) / row['name']) for row in rows)
        # one at a time while this cache does not know the account's store id: a file's answer does not set it, a sync does (it ran just before, so this is the rare case)
        for (row, path), (error, sent) in move_flight.ordered(items, send, server_files.AT_ONCE if store else 1):
            if isinstance(error, server.SignedOut):
                self.forget()
                break
            if isinstance(error, server.StoreChanged):
                self._begin_again()
                break
            if isinstance(error, server.NotHere):
                self.not_here = True
                break
            if error is not None:
                if type(error).__name__ != 'TooLarge':
                    break
                with self.db:
                    self.db.execute('INSERT INTO sync_aside (op, answer) VALUES (?, ?)',
                                    (json.dumps({'table': 'files', 'app_id': row['app_id'], 'name': row['name']}), json.dumps({'status': 'invalid', 'why': 'too large'})))
            if sent and path.is_file() and _sha(path.read_bytes()) != sent:
                continue   # attached anew while it was on its way: it still waits
            with self.db:
                self.db.execute('DELETE FROM sync_files_waiting WHERE app_id = ? AND name = ?', (row['app_id'], row['name']))
        return self.db.execute('SELECT COUNT(*) FROM sync_files_waiting').fetchone()[0]


class JobFiles:
    """The applications' side (sqlite.Applications with `sync` set on it): attach and files."""
    sync = None

    def attach(self, app_id, name, data, content_type):
        path = super().attach(app_id, name, data, content_type)
        self.sync._want_sent(app_id, Path(path).name, bytes(data))   # the name it was kept under: two names can be made one, then numbered
        return path

    def files(self, app_id):
        """The job's files, first fetching those the account holds and this computer lacks; one that cannot be fetched now is asked for again next time."""
        folder = self._folder(app_id)
        waiting = {row['name'] for row in self.db.execute('SELECT name FROM sync_files_waiting WHERE app_id = ?', (app_id,))}
        for row in self.db.execute('SELECT id, name, sha256 FROM sync_files_there WHERE app_id = ?', (app_id,)).fetchall():
            here = folder / row['name']
            if row['name'] in waiting or (here.is_file() and _sha(here.read_bytes()) == row['sha256']):
                continue
            try:
                body = self.sync.site.get_file(row['id'], self.sync.known_store())
            except OSError:
                continue
            if body is not None and _sha(body) == row['sha256'] and self.by_id(app_id):
                super().attach(app_id, row['name'], body, mimetypes.guess_type(row['name'])[0] or 'application/octet-stream')
        return super().files(app_id)
