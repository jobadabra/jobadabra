"""The account store's files, settings rows (ONE-DATABASE-API.md, "What preparing and filling read") and matches, beside src/stores/server.py.

A file goes to the account at once and raises when it isn't stored: nothing here queues it, so a move never says "complete" too early. The list is read from the
account, never from the cache. A settings row waits in the same queue as everything else, so settle() covers it.
Guarded by tests/unit/stores/test_store_server_files.py.
"""
import hashlib
import json

from . import base, move_flight, sqlite

POSTING_MAX = 12000   # base.ACCOUNT_MATCH_FIELDS; the sources' DESCRIPTION_LIMIT
AT_ONCE = 4   # files on the way together; the site takes them in one by one (600 requests a minute a device)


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
        self.sync, self._read = sync, None

    def _rows(self):
        """-> {(app, name): (id, data)} of every file the account holds now, as the account says it: never from what was sent from here.

        Why (2 Jan 2027): each call read the whole account, three times in every comparing round of a move. Where this run has read the account whole into the
        cache (sync.reload), and for each later call, only what changed since is asked. A file known from the cache has no `size`."""
        mark = self.sync.read_whole
        held, since = {}, 0
        if mark and self._read and self._read[0] is mark:
            held, since = dict(self._read[1]), self._read[2]
        elif mark:
            held = {(row['app_id'], row['name']): (row['id'], {'sha256': row['sha256']}) for row in self.sync.db.execute('SELECT * FROM sync_files_there')}
            since = self.sync._mark('upto', 0)
        while True:
            got = self.sync.site.sync([], since, self.sync.known_store())
            for change in got['changes']:
                if change['table'] != 'files':
                    continue
                held = {key: row for key, row in held.items() if row[0] != change['id']}
                if not change['deleted']:
                    held[(change['data'].get('app_id', ''), change['data']['name'])] = (change['id'], change['data'])
            since = got['rev']
            if not got['more']:
                break
        if mark:
            self._read = (mark, held, since)
        return held

    def _id(self, app, name):
        """Why (2 Jan 2027): reading the whole account to find one id is some 55 requests per file for a large one, past the day's allowance; only a file the cache
        never read is looked up there."""
        found = self.sync.db.execute('SELECT id FROM sync_files_there WHERE app_id = ? AND name = ?', (app, name)).fetchone()
        return found['id'] if found else (self._rows().get((app, name)) or (None,))[0]

    def every(self):
        """Each job's files and the person's own in one reading: {(app, name): sha256}."""
        return {key: data.get('sha256') for key, (_, data) in self._rows().items()}

    def list(self, app=''):
        return [{'app': owner, 'name': name, 'size': data.get('size'), 'sha256': data.get('sha256')}
                for (owner, name), (_, data) in sorted(self._rows().items()) if owner == app]

    def get(self, app, name):
        """-> the bytes, or None when the account has no such file."""
        file_id = self._id(app, name)
        return self.sync.site.get_file(file_id, self.sync.known_store()) if file_id else None

    def held(self):
        """The person's own files as this cache last read them: no request. The caller reads the account in first (sync refresh). `rev`: the version read, which a
        change hands back as `base`; None where the cache read the file before it kept versions."""
        return [{'name': row['name'], 'sha256': row['sha256'], 'rev': row['rev']} for row in self.sync.db.execute(
            "SELECT t.name, t.sha256, r.rev FROM sync_files_there t LEFT JOIN sync_files_rev r ON r.id = t.id WHERE t.app_id = '' ORDER BY t.name")]

    def gone(self, names):
        """Which of `names`, the person's own files, the account says it deleted, as this cache read it. A name merely not held is not among them."""
        marks = {row['mark'] for row in self.sync.db.execute('SELECT mark FROM sync_files_gone')}
        return [name for name in names if hashlib.sha256(name.encode('utf-8')).hexdigest() in marks]

    def put(self, app, name, data, base=None):
        """`base`: only over the version the caller decided on (0: none there), so that a newer one from another computer is not written over; the site refuses."""
        self.sync.site.put_file(app, name, bytes(data), self.sync.known_store(), **({} if base is None else {'base': base}))

    def put_all(self, items):
        """`items`: (app, name, bytes), taken as places come free. Several are on the way at once; yields each once stored, in the order given. The first that
        is not stored raises, and nothing after it is started."""
        store = self.sync.known_store()   # the cache's database is this thread's alone
        send = lambda item: self.sync.site.put_file(item[0], item[1], bytes(item[2]), store)
        for item, _ in move_flight.ordered(items, send, AT_ONCE):
            yield item

    def delete(self, app, name, base=None):
        file_id = self._id(app, name)
        if file_id:
            self.sync.site.delete_file(file_id, self.sync.known_store(), **({} if base is None else {'base': base}))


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
