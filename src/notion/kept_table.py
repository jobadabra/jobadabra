"""A Notion table kept on this computer, so a read asks only for what changed (A139). Notion stays the truth; the copy is only a faster read of it.

Why (22 Dec 2026, measured on 0.9.88): the Jobs list read the whole Job Matches table on every load, 34 pages of 100 rows one after another, and everything the app
asks Notion waits in one line of about 3 requests a second. A read is now two requests: the rows edited since the last one, and one block of 100 rows looked at again.
Notion never says a row was deleted, so the block finds it: a kept row its block no longer holds is gone. Each read looks at the next block, so a deleted or wrong row
heals within one round of the table. A finished round has compared every row, so it counts as a whole read; a copy that is missing, broken, without its marker, or
without a finished round for a week is read whole (a daily one would fall on the first start of the day, the slow one).
Guard: tests/unit/notion/test_kept_table.py.
"""
import contextlib
from datetime import datetime, timedelta
import hashlib
import json
import sqlite3
import sys
import time

from ..paths import DATA

VERSION = 1
FOLDER = DATA / 'cache' / 'notion-tables'   # a copy only: safe to delete
WHOLE_EVERY_S = 7 * 86400
SETTLE = timedelta(minutes=2)   # Notion rounds an edit's time down to the minute, and a search may lag an edit a little: the last minutes are asked again
SIZE = 100
START = '2000-01-01T00:00:00.000Z'   # before any row
KEEP = ('id', 'created_time', 'last_edited_time', 'url', 'archived', 'properties')


def _slim(page):
    """The page with what a list reads: the text of a text column without its styling, which is most of a page's size."""
    kept = {name: page[name] for name in KEEP if name in page}
    kept['properties'] = {name: {kind: [{'plain_text': part.get('plain_text', '')} for part in value] if kind in ('rich_text', 'title') and isinstance(value, list) else value
                                 for kind, value in prop.items()} for name, prop in (page.get('properties') or {}).items()}
    return kept


def _open(folder, database_id):
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f'{hashlib.sha256(str(database_id).encode()).hexdigest()[:16]}.sqlite'
    for last in (False, True):
        db = sqlite3.connect(path, timeout=20)
        try:
            db.execute('CREATE TABLE IF NOT EXISTS pages (id TEXT PRIMARY KEY, created TEXT, page TEXT)')
            db.execute('CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value TEXT)')
            db.commit()
            return db
        except sqlite3.DatabaseError:
            db.close()
            if last:
                raise
            path.unlink(missing_ok=True)   # not a database any more: only a copy, read whole again


def _ask(tracker, database_id, field=None, since='', cursor=None):
    """One page of the table: all of it, or the rows whose `field` time is `since` or later, oldest first."""
    body = {'page_size': SIZE}
    if field:
        body.update(filter={'timestamp': field, field: {'on_or_after': since}}, sorts=[{'timestamp': field, 'direction': 'ascending'}])
    if cursor:
        body['start_cursor'] = cursor
    return tracker._request('POST', f'databases/{database_id}/query', body)


def _all(tracker, database_id, field=None, since=''):
    pages, cursor = [], None
    while True:
        answer = _ask(tracker, database_id, field, since, cursor)
        pages.extend(answer['results'])
        if not answer.get('has_more'):
            return pages
        cursor = answer['next_cursor']


def _block(tracker, database_id, since):
    """The next rows by the time they were made, from `since` on. -> (rows, the time the next block starts at, '' at the table's end). Never stops inside one minute's rows."""
    pages, cursor = [], None
    while True:
        answer = _ask(tracker, database_id, 'created_time', since or START, cursor)
        pages.extend(answer['results'])
        if not answer.get('has_more'):
            return pages, ''
        until = pages[-1]['created_time']
        if until > pages[0]['created_time']:
            return pages, until
        cursor = answer['next_cursor']


def _before(stamp):
    return (datetime.fromisoformat(stamp.replace('Z', '+00:00')) - SETTLE).isoformat().replace('+00:00', 'Z')


def _put(db, pages):
    db.executemany('INSERT OR REPLACE INTO pages VALUES (?, ?, ?)', [(page['id'], page['created_time'], json.dumps(_slim(page))) for page in pages])


def _note(db, **values):
    db.executemany('INSERT OR REPLACE INTO meta VALUES (?, ?)', [(name, str(value)) for name, value in values.items()])


def _latest(pages, known=''):
    return max([known, *(page.get('last_edited_time') or '' for page in pages)])


def _read_whole(db, tracker, database_id, at):
    pages = _all(tracker, database_id)
    db.execute('DELETE FROM pages')
    _put(db, pages)
    _note(db, version=VERSION, whole_at=at, edited=_latest(pages), block='', round_at=at)


def _read_changes(db, tracker, database_id, meta, at):
    """What changed since the newest edit the copy has seen, by Notion's own clock, then one block compared with Notion."""
    changed = _all(tracker, database_id, 'last_edited_time', _before(meta['edited']))
    since = meta.get('block', '')
    looked, until = _block(tracker, database_id, since)
    kept = dict(db.execute('SELECT id, page FROM pages WHERE created >= ?' + (' AND created < ?' if until else ''), (since, until) if until else (since,)).fetchall())
    gone = kept.keys() - {page['id'] for page in looked}
    db.executemany('DELETE FROM pages WHERE id = ?', [(page_id,) for page_id in gone])
    told = {page['id'] for page in changed}
    inside = [page for page in looked if page['created_time'] != until and page['id'] not in told]   # the rows of the minute `until` belong to the next block
    wrong = sum(kept.get(page['id']) != json.dumps(_slim(page)) for page in inside)
    _put(db, [*looked, *changed])
    began = meta.get('round_at', at) if since else at
    _note(db, edited=_latest([*looked, *changed], meta['edited']), block=until, round_at=began, **({} if until else {'whole_at': began}))
    # Local log only (engine.log): `wrong` is a row the copy had wrong without Notion naming it as changed; it is put right here, and more than a few mean this read misses changes.
    print(f'Kept table: {len(changed)} changed, {len(gone)} gone, {wrong} wrong', file=sys.stderr)


def _usable(meta, at):
    """Whether the copy may be brought up to date: its own marker is there and every row was compared within a week (a clock set back counts as old)."""
    try:
        return meta.get('version') == str(VERSION) and bool(meta.get('edited')) and 0 <= at - float(meta['whole_at']) < WHOLE_EVERY_S
    except (KeyError, ValueError):
        return False


def rows(tracker, database_id, *, folder=None, now=time.time):
    """Every page of the table, as `tracker._query` gives them (styling left out).
    Notion not answering raises as before and leaves the copy as it was; a copy that cannot be kept is only slower."""
    try:
        db = _open(folder or FOLDER, database_id)
    except (OSError, sqlite3.Error):
        return _all(tracker, database_id)
    with contextlib.closing(db):
        try:
            meta = dict(db.execute('SELECT name, value FROM meta').fetchall())
            at = now()
            if not _usable(meta, at):
                _read_whole(db, tracker, database_id, at)
            else:
                _read_changes(db, tracker, database_id, meta, at)
            db.commit()
            return [json.loads(page) for page, in db.execute('SELECT page FROM pages ORDER BY created DESC, id')]
        except (sqlite3.Error, ValueError):
            db.rollback()
    return _all(tracker, database_id)


def forget(page_id, *, folder=None):
    """A page the app itself moved to Notion's trash leaves every kept table now, not when its block is next looked at: a trashed duplicate could else hide the row that stays."""
    for path in (folder or FOLDER).glob('*.sqlite'):
        with contextlib.suppress(sqlite3.Error), contextlib.closing(sqlite3.connect(path, timeout=20)) as db:   # a broken copy is read whole again anyway
            db.execute('DELETE FROM pages WHERE id = ?', (page_id,))
            db.commit()
