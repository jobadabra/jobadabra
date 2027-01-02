"""What the SQLite store does beside sqlite.py, which is at its 500-line cap: removing a row by its name (the person's "Remove this board", desktop/lib/job-boards-handlers.js),
keeping a job's files under names every system can write, and placing a record as it is (src/stores/move.py)."""
import contextlib
import os
import re
import stat
import time
import unicodedata
import uuid
from datetime import datetime, timezone
from pathlib import Path

from . import base


def _held(step):
    """Windows refuses, for a moment, to replace a file that is open and to open one being replaced: tried for a second."""
    for tries_left in range(49, -1, -1):
        try:
            return step()
        except PermissionError:
            if not tries_left:
                raise
            time.sleep(0.02)


def read_whole(path):
    """A text another process may be replacing (write_whole). -> its content."""
    return _held(lambda: path.read_text(encoding='utf-8'))


def write_whole(path, data):
    """Writes `data` (bytes) to `path` whole or not at all: a reader sees the old content or the new, never a part. Keeps the file's mode; a link stays a link.
    Why (2 Jan 2027): a flush read a Profile another process was still writing, and would have queued half of it, or nothing, as the person's change.
    Flushed to disk before the swap and its folder after, so a power cut leaves the old content or the new, never an empty file.
    Throws what the write or the rename throws; `path` then keeps its old content."""
    path = Path(os.path.realpath(path))
    temp = path.with_name(f'.{uuid.uuid4().hex}.private-tmp')   # short whatever the file's name; the ending is never carried or exported (desktop/lib/data-sorted.js)
    try:
        with open(temp, 'wb') as out:
            out.write(data)
            out.flush()
            os.fsync(out.fileno())
        if path.exists():
            os.chmod(temp, stat.S_IMODE(path.stat().st_mode))
        _held(lambda: os.replace(temp, path))
        if os.name != 'nt':   # Windows opens no folder
            with contextlib.suppress(OSError):
                folder = os.open(path.parent, os.O_RDONLY)
                try:
                    os.fsync(folder)
                finally:
                    os.close(folder)
    finally:
        temp.unlink(missing_ok=True)


class Placed:
    """Only the move home calls these: a record keeps its own id and every field (place), and one its source no longer has goes (drop)."""

    def place(self, record):
        unknown = set(record) - set(self.fields)
        if unknown:
            raise KeyError(f'not a field: {", ".join(sorted(unknown))}')
        return self._write(base.record(self.fields, record))

    def drop(self, row_id):
        if hasattr(self, 'delete'):
            self.delete(row_id)   # a job goes with its sections and files
            return
        with self.db:
            self.db.execute(f'DELETE FROM {self.table} WHERE id = ?', (row_id,))


class PlacedJob(Placed):
    def only(self, app_id, sections, files):
        """Takes off a job what its source no longer has: every section and file not named. The job itself stays, as the account deletes none it sent (move.py)."""
        gone = {row['name'] for row in self.db.execute('SELECT name FROM files WHERE app_id = ?', (app_id,))} - set(files)   # not files(): the account's fetches what lacks here
        with self.db:
            for name in set(self.sections(app_id)) - set(sections):
                self.db.execute('DELETE FROM sections WHERE app_id = ? AND name = ?', (app_id, name))
            for name in gone:
                self.db.execute('DELETE FROM files WHERE app_id = ? AND name = ?', (app_id, name))
        for name in gone:
            (self._folder(app_id) / name).unlink(missing_ok=True)


class PlacedByLink:
    """The same for matches, which are known by their job's link (base.row_key)."""

    def place(self, record):
        return self._write(base.row_key(record), base.record(self.fields, record))

    def drop(self, key):
        with self.db:
            self.db.execute('DELETE FROM matches WHERE url_key = ?', (key,))


class ByName:
    """For a table whose rows have a name_key column (employers)."""

    def remove(self, name):
        """Deletes the row of this name, compared without case; no such row: nothing happens."""
        with self.db:
            self.db.execute(f'DELETE FROM {self.table} WHERE name_key = ?', (name.casefold(),))


def file_name(name, limit=120):
    """A job file's name that every system can write. Why (31 Dec 2026, Sentry APP-7M): a CV named after a job title with | ? " < > * could not be written on Windows. The extension is kept."""
    clean = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', '-', str(name or '')).strip().rstrip('. ')
    if len(clean) > limit:
        stem, dot, ending = clean.rpartition('.')
        clean = f'{stem[:limit - len(ending) - 1].rstrip()}.{ending}' if dot and len(ending) <= 8 else clean[:limit].rstrip('. ')
    if re.fullmatch(r'(?i)(con|prn|aux|nul|com\d|lpt\d)(\..*)?', clean):   # Windows' own device names, with or without an extension
        clean = f'_{clean}'
    return clean or 'file'


def same_place(name):
    """What a disk takes for one file: macOS and Windows compare names without case, and macOS reads an accented letter written either way as one."""
    return unicodedata.normalize('NFC', name).casefold()


def numbered(clean, number, limit=120):
    """"name (2).ext". The stem makes room for the number: cut with the whole name instead, a long one lost the number again and was never free."""
    stem, dot, ending = clean.rpartition('.')
    if not (stem and len(ending) <= 8):
        stem, dot, ending = clean, '', ''
    tail = f' ({number}){dot}{ending}'
    return file_name(stem[:limit - len(tail)].rstrip() + tail, limit)


def new_or_held(table, values):
    """A new row of `table`, unless `values` name its id (the upkeep's own, ledger_store.upkeep_event_id): then the row already under it, archived or not, or a new one under it."""
    if not values.get('id'):
        return table._new(values)
    try:
        return table._get(values['id'])
    except KeyError:
        return table._write(base.record(table.fields, {**values, 'created_at': datetime.now(timezone.utc).isoformat(timespec='seconds')}))


def kept_name(original, data, folder, rows):
    """The name a job's file is written under: its own cleaned one, or "name (2).ext" where another original already has that name with other bytes (#5558).
    `rows`: the job's (name, original) rows; a row from before originals were remembered ('') counts as its own name. Names are compared as a disk does (same_place)."""
    for row in rows:
        if (row['original'] or row['name']) == original:
            return row['name']
    clean = file_name(original)
    taken = {same_place(row['name']): row['name'] for row in rows}
    name, number = clean, 1
    while (other := taken.get(same_place(name))) is not None:
        if other == name and (folder / other).is_file() and (folder / other).read_bytes() == data:
            break
        number += 1
        name = numbered(clean, number)
    return name


def attach(db, folder, app_id, name, data, content_type):
    """Writes a job's file into `folder` and keeps its row. -> the path.
    One write transaction from the pick to the row, so two writers cannot pick one name. A row keeps the original it was made with."""
    original = Path(name).name
    with db:
        db.execute('BEGIN IMMEDIATE')
        path = folder / kept_name(original, bytes(data), folder, db.execute('SELECT name, original FROM files WHERE app_id = ?', (app_id,)).fetchall())
        path.parent.mkdir(parents=True, exist_ok=True)
        write_whole(path, bytes(data))
        db.execute('INSERT INTO files (app_id, name, content_type, original) VALUES (?, ?, ?, ?) ON CONFLICT(app_id, name) '
                   "DO UPDATE SET content_type = excluded.content_type, original = CASE WHEN files.original = '' THEN excluded.original ELSE files.original END",
                   (app_id, path.name, content_type or '', original))
    return str(path)
