"""The cloud search on the account's database (ONE-DATABASE-API.md "The server's own work"), in place of the state file. Off unless SEARCH_STORE=database.

A run builds a temporary data/ folder from rows (src/hosted_rows.py; matches, employers and applications into the sqlite store), searches as ever, and writes back
only what changed. Invariants: nothing is written before the search is over; the memory is saved all or nothing (one save id, committed by its last body); the
matches go first, so a run stopped between the two finds them again and writes the same rows; a person's status is theirs (the site keeps it); a yes taken back
(403) ends the save at once. Until the first save the old state file is still read, and becomes rows. Tests: tests/unit/engine/test_hosted_rows.py."""
import hashlib
import json
import os
import sqlite3
import uuid
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from . import hosted_rows
from .hosted_state import JOBS
from .sources.ats import USER_AGENT
from .sources.feeds import DESCRIPTION_LIMIT
from .stores import base, sqlite

OPS, BYTES = 200, 3 * 1024 * 1024   # one body's most (the API's 200 ops and 4 MB, with room)
TAKEN = ('matches', 'employers')   # the tables the search writes; applications are only read


def on(env=None):
    """Whether this run uses the database rows: SEARCH_STORE=database in `env` (else os.environ)."""
    return (os.environ if env is None else env).get('SEARCH_STORE') == 'database'


def _call(url, token, body):
    """One JSON POST with the run's token. -> the parsed answer; raises urllib errors."""
    request = Request(url, data=json.dumps(body).encode(), method='POST', headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json', 'User-Agent': USER_AGENT})
    with urlopen(request, timeout=120) as response:
        return json.loads(response.read() or b'{}')


def batches(ops):
    """`ops` in bodies the API takes: at most OPS of them and about BYTES."""
    part, size = [], 0
    for op in ops:
        length = len(json.dumps(op))
        if part and (len(part) >= OPS or size + length > BYTES):
            yield part
            part, size = [], 0
        part.append(op)
        size += length
    yield part


def read_memory(site, token, call=_call):
    """-> {(table, kind, key): data} of the account's run memory, every page; raises urllib errors."""
    rows, after = {}, None
    while True:
        page = call(f'{site}/api/store/run/memory', token, {'after': after} if after else {})
        for row in page.get('rows', []):
            rows[row['table'], row.get('kind') or '', row['key']] = row['data']
        before, after = after, page.get('next')
        if not after:
            return rows
        if after == before:   # as in read_records: a run never asks the same page for ever
            raise RuntimeError(f'the database says there is more memory but its cursor did not move past {after}')


def _save(url, token, ops, call):
    """Posts `ops` as one save, applied when the last part arrives; raises on a refused or failed part, and then nothing changed."""
    save = uuid.uuid4().hex
    parts = list(batches(ops))
    for number, part in enumerate(parts, 1):
        # The site refuses a save whose parts are not numbered, and a commit that does not say how many there were (api/store-run.js).
        call(url, token, {'save': save, 'part': number, 'ops': part, **({'commit': True, 'parts': len(parts)} if number == len(parts) else {})})


def save_memory(site, token, ops, call=_call):
    """Writes `ops` to the run memory, all or nothing (_save)."""
    _save(f'{site}/api/store/run/memory', token, ops, call)


def read_records(site, token, call=_call):
    """-> {table: {id: (rev, data)}} for the account's live rows."""
    tables, since = {}, 0
    while True:
        page = call(f'{site}/api/store/run', token, {'since': since})
        for change in page.get('changes', []):
            found = tables.setdefault(change['table'], {})
            if change.get('deleted'):
                found.pop(change['id'], None)
            else:
                found[change['id']] = (change['rev'], change['data'])
        before, since = since, page.get('rev', since)
        if not page.get('more'):
            return tables
        if since == before:   # a half-read account would be searched as if the rest did not exist
            raise RuntimeError(f'the database says there is more but its revision did not move past {since}')


# What the day's insight and the weekly report read besides the search's own tables (src/ai/insights.py).
REPORT = ('events', 'interviews', 'insights')


def _insight_id(row):
    """One id per day, per week for the weekly report: a second maker's write lands on the same row and the first one stays."""
    day = date.fromisoformat(row['day'])
    if row['category'] == 'Weekly report':
        year, week, _ = day.isocalendar()
        return f'insight-week-{year}-{week:02d}'
    kind = 'process-' + hashlib.sha256(row['title'].encode()).hexdigest()[:10] if row['category'] == 'Process' else 'day'
    return f'insight-{kind}-{row["day"]}'


def _new_insights(folder, records):
    stores = _open(folder)
    try:
        held = records.get('insights', {})
        return [{'opId': uuid.uuid4().hex, 'table': 'insights', 'id': _insight_id(row), 'base': 0, 'set': {k: v for k, v in row.items() if k != 'id' and v != ''}}
                for row in stores.insights.list() if row['id'] not in held]
    finally:
        stores.matches.db.close()


def _local(stores):
    """The store settings of this run's own SQLite files under `stores` (a folder)."""
    return {'matches': {base.url_key(r['url']): r for r in stores.matches.list()},
            'employers': {r['name'].casefold(): r for r in stores.employers.list(active=None)}}


def _open(folder):
    """The run folder's store, opened."""
    return sqlite.open_store({'JOBADABRA_DATA_DIR': str(folder / 'data'), 'JOBADABRA_CONFIG_DIR': str(folder / 'config')})


def take_records(folder, records):
    """The account's matches, employers and applications into the run's sqlite store. -> what the store holds then."""
    (folder / 'data').mkdir(parents=True, exist_ok=True)
    stores = _open(folder)
    try:
        for _, data in records.get('matches', {}).values():
            stores.matches._write(base.url_key(data['url']), base.record(stores.matches.fields, data))
        for _, data in records.get('employers', {}).values():
            stores.employers.upsert(data)
        for _, data in records.get('applications', {}).values():
            # Why (1 Jan 2027, Codex on #5598): the old state file may hold this application already, and put() only adds: one link, one row.
            held = data.get('url') and stores.applications.get(data['url'])
            if held:
                stores.applications.delete(held['id'])
            stores.applications.put(data)
        # Events and interviews name their application by the account's id, so for these three the rows keep the account's ids.
        for row_id, (_, data) in records.get('applications', {}).items():
            mine = data.get('url') and stores.applications.get(data['url'])
            if mine and mine['id'] != row_id:
                stores.applications.delete(mine['id'])
                stores.applications._write({**mine, 'id': row_id})
        for table in REPORT:
            store = getattr(stores, table)
            for row_id, (_, data) in records.get(table, {}).items():
                store._write({**base.record(store.fields, data), 'id': row_id})
        return _local(stores)
    finally:
        stores.matches.db.close()


def _texts(folder):
    """{url key: posting text} of the jobs this run holds with their text."""
    path = folder / 'data' / JOBS
    if not path.exists():
        return {}
    with closing(sqlite3.connect(path, timeout=10)) as db:
        return {base.url_key(url): text for url, text in db.execute('SELECT url, description FROM jobs WHERE description IS NOT NULL AND url IS NOT NULL')}


def _posting(row, held, text, now):
    """What the match's `posting_text` should now say, or None to leave it: the phone and preparing on the server read it (field agreed with the site, 1 Jan 2027).
    A dismissed match that has not changed for AGE_DAYS lets its text go."""
    kept = (held or {}).get('posting_text') or ''
    old = (row.get('last_update') or '') < (now - timedelta(days=hosted_rows.AGE_DAYS)).isoformat(timespec='seconds')
    if row.get('status') == 'Dismissed' and old:
        return '' if kept else None
    return text[:DESCRIPTION_LIMIT] if text and not kept else None


def record_ops(folder, before, records, now=None):
    """The writes for what the run changed in its store: a new row whole, a known one only in the fields that differ; a match also carries its posting text."""
    now, texts = now or datetime.now(timezone.utc), _texts(folder)
    stores = _open(folder)
    try:
        after = _local(stores)
    finally:
        stores.matches.db.close()
    ops = []
    for table in TAKEN:
        there = {(base.url_key(d['url']) if table == 'matches' else d['name'].casefold()): (row_id, rev, d) for row_id, (rev, d) in records.get(table, {}).items()}
        for key, row in after[table].items():
            row_id, rev, held = there.get(key, ('', 0, None))
            # Why (1 Jan 2027, Codex on #5598): a row only the old state file held is also in `before`; the account has none, so it goes up whole.
            old = None if held is None else before.get(table, {}).get(key)
            changed = {k: v for k, v in row.items() if k != 'id' and (old is None or old.get(k) != v)}
            if set(changed) == {'last_update'}:
                changed = {}
            posting = _posting(row, held, texts.get(key), now) if table == 'matches' else None
            if posting is not None:
                changed['posting_text'] = posting
            if not changed:
                continue
            op = {'opId': uuid.uuid4().hex, 'table': table, 'id': row_id, 'base': rev, 'set': changed}
            if held is not None:
                op['was'] = {k: held.get(k) for k in changed}
            if table == 'matches':
                op['urlKey'] = key
            ops.append(op)
    return ops + _new_insights(folder, records)


def _sizes(rows):
    """'table N rows X MB, ...' for (table, row) pairs: what a run's log says of the database's use."""
    found = {}
    for table, row in rows:
        count, size = found.get(table, (0, 0))
        found[table] = (count + 1, size + len(json.dumps(row)))
    return ', '.join(f'{table} {count} rows {size / 1024 / 1024:.1f} MB' for table, (count, size) in sorted(found.items())) or 'nothing'


class Run:
    """One run's rows: pull() before the search, push() after it."""

    def __init__(self, site, token, folder, call=_call):
        """`folder` is the run's own; `call` is swapped by tests."""
        self.site, self.token, self.folder, self.call = site, token, folder, call
        self.memory, self.records, self.local, self.reports = {}, {}, {}, False

    def pull(self):
        """-> True when there was memory in rows. None yet: the caller brings the old state file, and the first save turns it into rows."""
        self.memory = read_memory(self.site, self.token, self.call)
        if self.memory:
            hosted_rows.build(self.folder, self.memory)
        return bool(self.memory)

    def moved(self):
        """Reads the account's live rows once. -> True only when its move to the database is committed. False while it is filling (`moving`), when it never moved,
        and without the person's yes (403); raises when the site cannot be read. The run then goes on as before: no row is read or written."""
        flags = []

        def call(*sent):
            page = self.call(*sent)
            self.reports = page.get('insights') is True   # the site's switch: this run makes the day's insight
            flags.append((bool(page.get('moving')), page.get('moved') is True))
            return page

        try:
            self.records = read_records(self.site, self.token, call)
        except HTTPError as error:
            if error.code == 403:
                return False
            raise
        return flags[-1][1] and not any(moving for moving, _ in flags)

    def pull_records(self):
        """Lays the rows moved() read (applications, matches and other records) into the run's store."""
        self.local = take_records(self.folder, self.records)

    def push(self):
        """Writes what the run changed: records first, then the memory rows that differ; raises on a refused write."""
        found = record_ops(self.folder, self.local, self.records)
        if found:
            _save(f'{self.site}/api/store/run', self.token, found, self.call)
        now_held = hosted_rows.dump(self.folder)
        writes = hosted_rows.changes(self.memory, now_held)
        if writes:
            save_memory(self.site, self.token, writes, self.call)
        print(f'hosted run: database: {len(found)} records; memory written: {_sizes((w["table"], w) for w in writes)}; memory held: {_sizes((k[0], v) for k, v in now_held.items())}')
