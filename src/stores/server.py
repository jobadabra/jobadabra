"""The account's database on our server as a store: reads from a local cache (the sqlite store), writes sent out at once and queued while there is no connection.

Spec: ~/Documents/jobadabra/ONE-DATABASE.md piece 2, and ONE-DATABASE-API.md (contract v1). Registered, and chosen only by a finished move (desktop/lib/server-move.js).
A `site` is any object with sync(ops, since, store) -> the POST /api/store/sync answer {store, results, changes, rev, more}; it raises OSError while the site cannot be
reached (offline, 503, 429), SignedOut on 401 and StoreChanged on 409; the real one is src/stores/site_http.py. Files and settings rows: server_files.py. Not here yet: documents, `age` on stage and status (callers do not
say yet whether a person set them), and the sentences the person reads after a 401 or a 409.
Guarded by tests/unit/stores/test_store_server.py (the contract suite plus the queue and the refresh).
"""
import contextlib
import functools
import hashlib
import json
import logging
import os
import time
import uuid

from . import base, server_aside, server_files, server_jobfiles, server_signout, sqlite
from .locked import writing

# The cache's tables that go to the account: table -> the column a row is known by. `files` go by their own route (server_files.py).
KEYS = {'applications': 'id', 'events': 'id', 'matches': 'url_key', 'interviews': 'id', 'insights': 'id', 'employers': 'id',
        'agent_runs': 'id', 'cron_runs': 'id', 'settings': 'id'}
ARCHIVABLE = ('events', 'interviews')
NEEDS_URL_KEY = ('applications', 'matches')
BATCH = 200   # the site's limit of ops in one call
PERSON_FIELD = {'applications': 'stage', 'matches': 'status'}   # the site's: whose change wins by who made it last
log = logging.getLogger(__name__)


class SignedOut(OSError):
    """401: this device was signed out. The cache and the queue stay until the same account signs in again."""


class StoreChanged(OSError):
    """409: the account's data was deleted and begun anew."""


def job_id(url):
    """The id of a new job's row, the same on every device and on the server: from its normalised link, as a match's always was."""
    return uuid.uuid5(uuid.NAMESPACE_URL, base.url_key(url)).hex if (url or '').strip() else uuid.uuid4().hex


class NotHere(OSError):
    """409: the account's data is not on the server (moved back to a computer, or never moved). Nothing is lost; the app must say it."""


class NotSettled(RuntimeError):
    """A move cannot go on: the account does not hold everything, or could not be read."""


def _place(entity, record):
    """A move's write: the record under its own id (a match: its link), every field as given."""
    row = base.record(entity.fields, dict(record))
    if not isinstance(entity, sqlite.Matches):
        return entity._write(row)
    return entity._write(base.row_key(row), {**row, 'id': job_id(row['url']) if row['url'] else row['id']})


def _drop(entity, record_id):
    """A move's removal, by id (a match: by its link)."""
    if isinstance(entity, sqlite.Matches):
        entity.remove(record_id)
    elif isinstance(entity, sqlite.Applications):
        entity.delete(record_id)
    else:
        with entity.db:
            entity.db.execute(f'DELETE FROM {entity.table} WHERE id = ?', (record_id,))


class Applications(server_jobfiles.JobFiles, sqlite.Applications):
    def _new(self, values):
        return self._write(base.record(self.fields, {**values, 'id': job_id(values.get('url')), 'created_at': sqlite._now()}))

    def put(self, record):
        """A copied row gets the same id as a new one, unless the source holds its link twice."""
        values = {name: value for name, value in dict(record).items() if name in self.fields}
        row_id = job_id(values.get('url'))
        if self.by_id(row_id):
            row_id = uuid.uuid4().hex
        return self._write(base.record(self.fields, {**values, 'id': row_id, 'created_at': values.get('created_at') or sqlite._now()}))


def cache_env(env):
    """The cache's own folder, one per account, so what waits for one account is never shown to or sent to another. Its texts are its own files too."""
    account = hashlib.sha256((env.get('JOBADABRA_ACCOUNT_ID') or '').encode()).hexdigest()[:16]
    kept = {name: value for name, value in env.items() if name not in sqlite.Texts.VARIABLES.values()}
    return {**kept, 'JOBADABRA_DATA_DIR': str(sqlite.root(env) / 'account' / account)}
ENTITIES = ('applications', 'events', 'matches', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs', 'texts')

JOINED = '\x1f'   # a section's key joins its job and its name; neither holds this character

LAYOUT = """
    CREATE TABLE IF NOT EXISTS sync_dirty (seq INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL, key TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_queue (seq INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL, key TEXT NOT NULL, op TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_seen (tbl TEXT NOT NULL, key TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL, data TEXT, PRIMARY KEY (tbl, key));
    CREATE TABLE IF NOT EXISTS sync_aside (seq INTEGER PRIMARY KEY AUTOINCREMENT, op TEXT NOT NULL, answer TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_mark (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TEMP TABLE IF NOT EXISTS applying (yes INTEGER);
"""


def _watch(db):
    """Notes every row this connection changes, except while the site's own changes are being written in."""
    columns = {**KEYS, 'sections': None}
    for table, column in columns.items():
        for event, row in (('INSERT', 'NEW'), ('UPDATE', 'NEW'), ('DELETE', 'OLD')):
            key = f'{row}.{column}' if column else f"{row}.app_id || char(31) || {row}.name"
            db.execute(f"CREATE TEMP TRIGGER IF NOT EXISTS sync_{table}_{event.lower()} AFTER {event} ON main.{table} "
                       f"WHEN NOT EXISTS (SELECT 1 FROM applying) BEGIN INSERT INTO sync_dirty (tbl, key) VALUES ('{table}', {key}); END")


class Sync(server_aside.Aside, server_jobfiles.Waiting):
    """The queue out and the changes in, for one cache. `stores`: the sqlite store over the same database; `db`: its connection."""

    def __init__(self, db, stores, site, folder):
        self.db, self.stores, self.site, self.folder = db, stores, site, folder
        self.signed_out, self.person, self.collecting = False, False, False
        with db:
            db.executescript(LAYOUT + server_jobfiles.LAYOUT)
            _watch(db)

    def _current(self, table, key):
        """The row as the account should hold it, or None when it is gone (an archived event or interview counts as gone)."""
        if table == 'sections':
            app_id, name = key.split(JOINED, 1)
            found = self.db.execute('SELECT markdown FROM sections WHERE app_id = ? AND name = ?', (app_id, name)).fetchone()
            return {'app_id': app_id, 'name': name, 'markdown': found['markdown']} if found else None
        archived = ' AND archived = 0' if table in ARCHIVABLE else ''
        found = self.db.execute(f'SELECT data FROM {table} WHERE {KEYS[table]} = ?{archived}', (key,)).fetchone()
        return json.loads(found['data']) if found else None

    def _seen(self, table, key):
        """-> (the site's id, its rev, the data as last seen or sent). A row never sent: its id is the key, but a section's is the site's to make."""
        found = self.db.execute('SELECT id, rev, data FROM sync_seen WHERE tbl = ? AND key = ?', (table, key)).fetchone()
        if not found:
            return ('' if table in ('sections', 'matches') else key), 0, None
        return found['id'], found['rev'], json.loads(found['data']) if found['data'] else None

    def _remember(self, table, key, site_id, rev, data):
        self.db.execute('INSERT INTO sync_seen (tbl, key, id, rev, data) VALUES (?, ?, ?, ?, ?) '
                        'ON CONFLICT(tbl, key) DO UPDATE SET id = excluded.id, rev = excluded.rev, data = excluded.data',
                        (table, key, site_id, rev, None if data is None else json.dumps(data, ensure_ascii=False)))

    def queue(self, table, key, data):
        """One change for the account: the fields that differ from what was last seen or sent, with their old values, under an id that stays the same on every retry."""
        site_id, rev, was = self._seen(table, key)
        if data is None:
            if was is None:
                return   # made and removed before it was ever sent
            op = {'delete': True}
            if table == 'sections':
                op['set'] = {'app_id': was['app_id'], 'name': was['name']}
        else:
            changed = {name: value for name, value in data.items() if was is None or was.get(name) != value}
            if table == 'settings' and was is not None:
                changed.update({name: None for name in was if name not in data})   # a row is replaced whole
            if not changed:
                return
            # A new row says it was empty before: where the site already holds this job, it keeps what it has and takes what it lacks.
            op = {'set': changed, 'was': {name: '' if was is None else was[name] for name in changed if was is None or name in was}}
            if was is None:
                op['base'] = 0
            if table == 'sections':
                changed.update(app_id=data['app_id'], name=data['name'])
        if table == 'matches':
            site_id = site_id or (data or was)['id']
        if table in NEEDS_URL_KEY:
            op['urlKey'] = base.row_key(data or was)
        if self.person and PERSON_FIELD.get(table) in op.get('set', {}):
            op['personAt'] = time.time()
        self.db.execute('INSERT INTO sync_queue (tbl, key, op) VALUES (?, ?, ?)',
                        (table, key, json.dumps({'opId': uuid.uuid4().hex, 'table': table, **({'id': site_id} if site_id else {}), **op}, ensure_ascii=False)))
        self._remember(table, key, site_id, rev, data)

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
            if held.get('markdown'):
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

    def known_store(self):
        return self._mark('store', None)

    def _mark(self, name, default):
        found = self.db.execute('SELECT value FROM sync_mark WHERE name = ?', (name,)).fetchone()
        return json.loads(found['value']) if found else default

    def _set_mark(self, name, value):
        self.db.execute('INSERT INTO sync_mark (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value', (name, json.dumps(value)))

    def _batch(self):
        """The next ops to send, each with the site's id and rev as known now (an earlier answer may have given them)."""
        rows = self.db.execute('SELECT seq, tbl, key, op FROM sync_queue ORDER BY seq LIMIT ?', (BATCH,)).fetchall()
        ops = []
        for row in rows:
            op = json.loads(row['op'])
            site_id, rev, _ = self._seen(row['tbl'], row['key'])
            set_at = op.pop('personAt', None)
            if set_at is not None:
                op['age'] = {PERSON_FIELD[row['tbl']]: max(0, int(time.time() - set_at))}
            ops.append({'base': rev, **op, **({'id': site_id} if site_id else {})})
        return rows, ops

    def _adopt(self, table, key, site_id):
        """The site holds this job under another id (a row moved there from before): this cache's row takes that id, and goes out again as new,
        so the site keeps what it has and takes what this one adds. Its notes, events and interviews follow it."""
        data = self._current(table, key)
        if data is None:
            return
        self.db.execute('DELETE FROM sync_queue WHERE tbl = ? AND key = ?', (table, key))
        self.db.execute('DELETE FROM sync_seen WHERE tbl = ? AND key = ?', (table, key))
        if table == 'matches':
            self._remember(table, key, site_id, 0, None)
            self.db.execute('INSERT INTO sync_dirty (tbl, key) VALUES (?, ?)', (table, key))
            return
        sections = self.db.execute('SELECT name, markdown FROM sections WHERE app_id = ?', (key,)).fetchall()
        with self._unnoted():
            self.db.execute('DELETE FROM applications WHERE id = ?', (key,))
            self.db.execute('DELETE FROM sections WHERE app_id = ?', (key,))
        for table_of_old in ('sync_queue', 'sync_seen'):
            self.db.execute(f"DELETE FROM {table_of_old} WHERE tbl = 'sections' AND key LIKE ?", (key + JOINED + '%',))
        self.db.execute('INSERT INTO applications (id, url_key, stage, data) VALUES (?, ?, ?, ?)',
                        (site_id, base.row_key({**data, 'id': site_id}), data['stage'] or '', json.dumps({**data, 'id': site_id}, ensure_ascii=False)))
        for row in sections:
            self.db.execute('INSERT INTO sections (app_id, name, markdown) VALUES (?, ?, ?)', (site_id, row['name'], row['markdown']))
        # A change already waiting would go out still pointing at the old id.
        for waiting in self.db.execute('SELECT seq, op FROM sync_queue').fetchall():
            op = json.loads(waiting['op'])
            if op.get('set', {}).get('app_id') == key:
                op['set']['app_id'] = site_id
                self.db.execute('UPDATE sync_queue SET op = ? WHERE seq = ?', (json.dumps(op, ensure_ascii=False), waiting['seq']))
        for linked in ARCHIVABLE:
            self.db.execute(f"UPDATE {linked} SET data = json_set(data, '$.app_id', ?) WHERE json_extract(data, '$.app_id') = ?", (site_id, key))

    @contextlib.contextmanager
    def _unnoted(self):
        """Changes made inside are the site's own, or a move of ids: not to be sent."""
        self.db.execute('INSERT INTO applying (yes) VALUES (1)')
        try:
            yield
        finally:
            self.db.execute('DELETE FROM applying')

    def _begin_again(self):
        """409: the unsent changes are kept in a file of their own and never sent; the cache is emptied, to be loaded from the start."""
        if server_signout.unconfirmed(self):
            return
        self.collect()
        # What the deleted data had refused goes into the same file: kept, and no longer in a move's way.
        unsent = [json.loads(row['op']) for table in ('sync_aside', 'sync_queue') for row in self.db.execute(f'SELECT op FROM {table} ORDER BY seq')]
        if unsent:
            path = self.folder / f'unsent-{uuid.uuid4().hex[:8]}.json'
            path.write_text(json.dumps(unsent, ensure_ascii=False), encoding='utf-8')
        log.warning('The account began its data anew: %d unsent change(s) were set aside and not sent', len(unsent))
        self._empty()

    def forget(self):
        """This computer was signed out (server_signout.py)."""
        server_signout.drop_copy(self, (*KEYS, 'sections', 'sync_dirty', 'sync_files_there'))

    def _call(self, ops):
        """One call to the site -> its answer, or None: not reached, busy, signed out (`signed_out` says so), or begun anew."""
        if not self.home():
            return None
        try:
            got = self.site.sync(ops, self._mark('upto', 0), self._mark('store', None))
        except StoreChanged:
            self._begin_again()
            return None
        except SignedOut:
            self.forget()
            return None
        except NotHere:
            self.not_here = True
            return None
        except OSError:
            return None
        self.signed_out = self.not_here = False
        with self.db:
            self._set_mark('store', got['store'])
            self._set_mark('out', False)
        return got

    def _answered(self, rows, ops, results):
        """Takes off the queue what the site has dealt with. -> False when the rest must wait, so that the order holds."""
        answers = {answer['opId']: answer for answer in results}
        with self.db:
            for row, op in zip(rows, ops):
                answer = answers.get(op['opId'])
                if not answer or answer['status'] == 'busy' or answer.get('why') == 'full':
                    return False
                self.db.execute('DELETE FROM sync_queue WHERE seq = ?', (row['seq'],))
                if answer['status'] == 'ok':
                    self.db.execute('UPDATE sync_seen SET id = ?, rev = ? WHERE tbl = ? AND key = ?',
                                    (answer.get('id') or op.get('id', ''), answer.get('rev') or op['base'], row['tbl'], row['key']))
                    self._went(row, op)
                    if set(answer.get('kept') or ()) & set(server_aside.TEXT_FIELDS):
                        self._take_theirs(row, op)   # a text changed on both sides, and the site shows only its own (no keep-both there yet)
                elif answer['status'] == 'taken' and row['tbl'] in NEEDS_URL_KEY:
                    self._adopt(row['tbl'], row['key'], answer['id'])
                elif answer.get('why') == 'newer':
                    self._take_theirs(row, op)
                elif answer['status'] != 'gone':   # refused, invalid: never sent again, and kept to be looked at
                    self._put_aside(row, op, answer)
        return True

    @contextlib.contextmanager
    def together(self):
        """`with stores.sync.together():` — many writes go out in one go at the end, in batches of BATCH, not one call each (a move writes thousands)."""
        outer, self.collecting = not self.collecting, True
        try:
            yield
        finally:
            if outer:
                self.collecting = False
                self.flush()

    def flush(self):
        """Sends what is queued, oldest first. -> how many still wait (the site not reached, busy or full). Inside together(): later, at its end."""
        self.collect()
        if self.collecting:
            return 0
        while True:
            rows, ops = self._batch()
            if not rows:
                break
            got = self._call(ops)
            if got is None or not self._answered(rows, ops, got['results']):
                break
        waiting = self.db.execute('SELECT COUNT(*) FROM sync_queue').fetchone()[0]
        return waiting or self._send_files()   # a file goes after the records it belongs to

    def refresh(self):
        """Writes the account's changes since the last time into the cache. A row with a change still waiting here is left, and asked for again. -> whether the site answered."""
        self.flush()
        if not self.home():
            return False
        held_back = None
        since = self._mark('upto', 0)
        while True:
            try:
                got = self.site.sync([], since, self._mark('store', None))
            except StoreChanged:
                if server_signout.unconfirmed(self):
                    return False   # nothing was emptied, so there is nothing to read from the start
                self._begin_again()
                since, held_back = 0, None
                continue
            except SignedOut:
                self.forget()
                return False
            except NotHere:
                self.not_here = True
                return False
            except OSError:
                return False
            self.signed_out = self.not_here = False
            waiting = {(row['tbl'], row['key']) for row in self.db.execute('SELECT tbl, key FROM sync_queue')}
            with self._unnoted():
                for change in got['changes']:
                    if change['table'] == 'files':
                        self._note_file(change)
                    if change['table'] not in KEYS and change['table'] not in ('sections', 'texts'):
                        continue
                    key = self._key(change)
                    if (change['table'], key) in waiting:
                        held_back = change['rev'] - 1 if held_back is None else min(held_back, change['rev'] - 1)
                    elif key:
                        data = None if change['deleted'] else self._whole(change['table'], change['data'])
                        self._apply(change['table'], key, data)
                        with self.db:
                            self._remember(change['table'], key, change['id'], change['rev'], data)
            since = got['rev']
            with self.db:
                self._set_mark('store', got['store'])
                self._set_mark('out', False)
                self._set_mark('upto', since if held_back is None else min(since, held_back))
            if not got['more']:
                return True

    def settle(self):
        """For a move: returns only when the account holds everything written here. Raises when something still waits or was refused."""
        waiting = self.flush()
        aside = self.db.execute('SELECT COUNT(*) FROM sync_aside').fetchone()[0]
        if waiting or aside:
            raise NotSettled(f'{waiting} change(s) still waiting, {aside} refused')

    def reload(self):
        """For a move: the cache is emptied and read again from the account, so that it says what the account holds, not what was written here."""
        self.settle()
        self._empty()
        if not self.refresh():
            raise NotSettled('the account could not be read')

    def _empty(self):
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

    def _whole(self, table, data):
        """The site keeps no empty field of a new row, so its row may lack some of ours. A section with nothing under its heading arrives without its text."""
        if table == 'sections':
            data = {'markdown': '', **data}
        return {**dict.fromkeys(getattr(getattr(self.stores, table, None), 'fields', ()), ''), **data}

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


class Texts(sqlite.Texts):
    """The account's texts in its cache. Emptying one is noted beside the queue, before the file is written: an empty file without that note is damage, not an edit."""

    def __init__(self, folder, env, db):
        super().__init__(folder, env)
        self.db = db

    def set(self, name, markdown):
        self.path(name)   # no note under a name that is no text
        with self.db:
            self.db.execute('DELETE FROM sync_mark WHERE name = ?', (f'emptied:{name}',))
            if not markdown:
                self.db.execute('INSERT INTO sync_mark (name, value) VALUES (?, ?)', (f'emptied:{name}', 'true'))
        super().set(name, markdown)


class _Sent:
    """One entity of the cache whose every call is followed by sending what it changed. Same method names and parameters."""

    def __init__(self, entity, sync):
        for name in dir(entity):
            method = getattr(entity, name)
            if not name.startswith('_') and callable(method):
                setattr(self, name, self._then(method, sync))
        if hasattr(entity, '_write'):
            for name, write in (('place', _place), ('drop', _drop)):
                setattr(self, name, self._then(functools.partial(write, entity), sync))

    @staticmethod
    def _then(method, sync):
        @functools.wraps(getattr(method, 'func', method))
        def call(*args, **kwargs):
            result = method(*args, **kwargs)
            sync.flush()
            return result
        return call


class _Stores(base.Stores):
    @contextlib.contextmanager
    def by_person(self):
        self.sync.collect()   # what was changed before is not the person's
        self.sync.person = True
        try:
            yield
        finally:
            self.sync.collect()
            self.sync.person = False

def open_store(env=None, site=None):
    """`env` as the sqlite store's, plus JOBADABRA_ACCOUNT_ID and JOBADABRA_DEVICE_TOKEN. `site`: see the module's head; with neither one nor a token every change
    waits in the queue."""
    env = cache_env(os.environ if env is None else env)
    if site is None and env.get('JOBADABRA_DEVICE_TOKEN'):
        from .site_http import SITE, HttpSite   # it names this module's exceptions
        site = HttpSite(env['JOBADABRA_DEVICE_TOKEN'], env.get('JOBADABRA_SITE') or SITE, env.get('JOBADABRA_MOVE', ''))
    cache = sqlite.open_store(env)
    db, folder = cache.applications.db, sqlite.root(env)
    cache.applications, cache.matches = Applications(db, folder / 'files'), server_files.Matches(db)
    cache.texts = Texts(cache.texts.folder, env, db)
    sync = Sync(db, cache, site or _Unreached(), folder)
    cache.applications.sync = sync
    entities = {name: _Sent(getattr(cache, name), sync) for name in ENTITIES}
    stores = _Stores(name='server', **entities)
    stores.sync, stores.files, stores.settings = sync, server_files.Files(sync), server_files.Settings(sync)
    return stores


class _Unreached:
    def sync(self, ops, since, store):
        raise ConnectionError('no site yet')
