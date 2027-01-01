"""The account store's files, settings rows (ONE-DATABASE-API.md, "What preparing and filling read") and matches, beside src/stores/server.py.

A file goes to the account at once and raises when it isn't stored: nothing here queues it, so a move never says "complete" too early. The list is read from the
account, never from the cache. A settings row waits in the same queue as everything else, so settle() covers it.
Guarded by tests/unit/stores/test_store_server_files.py.
"""
import hashlib
import json

from . import base, sqlite

POSTING_MAX = 12000   # base.ACCOUNT_MATCH_FIELDS; the sources' DESCRIPTION_LIMIT


class Matches(sqlite.Matches):
    """The account's matches hold base.ACCOUNT_MATCH_FIELDS too, and may hold fields a newer version knows and this one does not: a write here leaves those be."""
    fields = (*base.MATCH_FIELDS, *base.ACCOUNT_MATCH_FIELDS)

    def upsert(self, job):
        if job.get('posting_text'):
            job = {**job, 'posting_text': job['posting_text'][:POSTING_MAX]}
        return super().upsert(job)

    def _write(self, key, row):
        found = self.db.execute('SELECT data FROM matches WHERE url_key = ?', (key,)).fetchone()
        unknown = {name: value for name, value in json.loads(found['data']).items() if name not in self.fields} if found else {}
        super()._write(key, {**unknown, **row})
        return dict(row)


class Files:
    """`app` '' is the person's own files, their name the path under the app's data folder (with "/"). Raises OSError (offline), SignedOut, StoreChanged,
    TooLarge or Full (src/stores/site_http.py)."""

    def __init__(self, sync):
        self.sync = sync

    def _rows(self):
        """-> {(app, name): (id, data)} of every file the account holds now."""
        held, since = {}, 0
        while True:
            got = self.sync.site.sync([], since, self.sync.known_store())
            for change in got['changes']:
                if change['table'] != 'files':
                    continue
                if change['deleted']:
                    held = {key: row for key, row in held.items() if row[0] != change['id']}
                else:
                    held[(change['data'].get('app_id', ''), change['data']['name'])] = (change['id'], change['data'])
            since = got['rev']
            if not got['more']:
                return held

    def every(self):
        """Each job's files and the person's own in one reading: {(app, name): sha256}."""
        return {key: data.get('sha256') for key, (_, data) in self._rows().items()}

    def list(self, app=''):
        return [{'app': owner, 'name': name, 'size': data.get('size'), 'sha256': data.get('sha256')}
                for (owner, name), (_, data) in sorted(self._rows().items()) if owner == app]

    def get(self, app, name):
        """-> the bytes, or None when the account has no such file."""
        row = self._rows().get((app, name))
        return self.sync.site.get_file(row[0], self.sync.known_store()) if row else None

    def held(self):
        """The person's own files as this cache last read them: no request. The caller reads the account in first (sync refresh)."""
        return [{'name': row['name'], 'sha256': row['sha256']} for row in self.sync.db.execute("SELECT name, sha256 FROM sync_files_there WHERE app_id = '' ORDER BY name")]

    def gone(self, names):
        """Which of `names`, the person's own files, the account says it deleted, as this cache read it. A name merely not held is not among them."""
        marks = {row['mark'] for row in self.sync.db.execute('SELECT mark FROM sync_files_gone')}
        return [name for name in names if hashlib.sha256(name.encode('utf-8')).hexdigest() in marks]

    def put(self, app, name, data):
        self.sync.site.put_file(app, name, bytes(data), self.sync.known_store())

    def delete(self, app, name):
        row = self._rows().get((app, name))
        if row:
            self.sync.site.delete_file(row[0], self.sync.known_store())


class Settings:
    """One row per id (`search`, `fill_switches`, …): an object, replaced whole."""

    def __init__(self, sync):
        self.sync = sync

    def get(self, row_id):
        found = self.sync.db.execute('SELECT data FROM settings WHERE id = ?', (row_id,)).fetchone()
        return json.loads(found['data']) if found else None

    def set(self, row_id, data):
        if self.get(row_id) != data:
            with self.sync.db:
                self.sync.db.execute('INSERT INTO settings (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data',
                                     (row_id, json.dumps(data, ensure_ascii=False)))
        self.sync.flush()
