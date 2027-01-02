"""The move's other half (move.py): what is the person's but lies only on this computer, in the app's folder: the CV, letters, search settings, choices.

Which files and settings those are is the app's list (desktop/lib/data-sorted.js); this only carries them and compares: a file is there when the account's own list names it with the
same SHA-256, so a second run sends what differs and nothing twice. Nothing here is changed or deleted on this computer. A job's files go the same way (job_files_up), and come back to a computer that lacks them (job_files_down).
The target: `files` list/get/put/delete by (app, name), app '' for the person's own; `settings` get/set by id.
Guard: tests/unit/stores/test_store_move_own.py.
"""
import functools
import hashlib
import json
import mimetypes
import re
from datetime import datetime, timezone
from pathlib import Path

from ..notion.client import job_code
from . import sqlite, sqlite_rows
from .notion_page import named

LARGEST = 10_000_000   # a file the site takes (ONE-DATABASE-API.md, Limits)
PIECE = re.compile(r'(.+)\.piece-\d{3}-of-(\d{3})')
FROM_NOTION = 'cv/sources/from-notion'


class TooBig(ValueError):
    """Files the account cannot hold: `names`. The move is not complete without them, and says which."""
    def __init__(self, names):
        super().__init__(f'{len(names)} file(s) too big')
        self.names = names


def pieces(name, body):
    """[(name, bytes)]: a file over the site's limit (a recorded call) goes in numbered pieces; `whole` is the way back."""
    if len(body) <= LARGEST:
        return [(name, body)]
    parts = [body[at:at + LARGEST] for at in range(0, len(body), LARGEST)]
    return [(f'{name}.piece-{n:03}-of-{len(parts):03}', part) for n, part in enumerate(parts, 1)]


def whole(names):
    """{file: [its pieces in order]} of the names the account lists; a file with a piece missing is left out."""
    found = {}
    for name in sorted(names):
        cut = PIECE.fullmatch(name)
        found.setdefault((cut[1], int(cut[2])) if cut else (name, 1), []).append(name)
    return {name: parts for (name, count), parts in found.items() if len(parts) == count}


def _from_still(copy):
    """While the files are sent and compared, a name is read from the copy made when the app paused (Own `still`). All else reads and writes the app's folder."""
    @functools.wraps(copy)
    def reading(own, *args):
        own.comparing = True
        try:
            return copy(own, *args)
        finally:
            own.comparing = False
    return reading


class Own:
    """`root`: the app's folder. `files`: paths under it. `settings`: {id: what it holds}. `still`: a folder with the files as they stood when the app paused
    (desktop/lib/server-move.js freeze): what is there is sent and compared instead of the file the app may be rewriting. What the move writes goes to `root`."""
    def __init__(self, root, files=(), settings=None, still=None):
        self.root, self.files, self.settings = Path(root).resolve(), list(files), dict(settings or {})
        self.still, self.comparing = Path(still).resolve() if still else None, False

    @classmethod
    def read(cls, path):
        return cls(**json.loads(Path(path).read_text(encoding='utf-8')))

    def _path(self, name):
        path = (self.root / name).resolve()
        if not path.is_relative_to(self.root):
            raise ValueError('a file outside the app\'s folder')
        kept = self.still / name if self.comparing and self.still else None   # the name was checked above
        return kept if kept and kept.is_file() else path

    def cv_print(self, row):
        """The SHA-256 of the job's own CV: the PDF under its code, with its record; '' when it has none."""
        url = (row.get('url') or '').strip()
        if not url:
            return ''
        pdf, record = (self._path(f'cv/tailored/{job_code(url)}.{end}') for end in ('pdf', 'json'))
        return _sha(pdf.read_bytes()) if pdf.is_file() and record.is_file() else ''

    def cv_prints(self):
        """The SHA-256 of the CVs the folder holds, as a job's own or brought from Notion beside them. A PDF without its record is neither: the app
        cannot find it (a move cut off between the two writes)."""
        return {_sha(self._path(name).read_bytes()) for name in self.files
                if (name.startswith('cv/tailored/') and self._path(name).is_file() and self._path(name).with_suffix('.json').is_file())
                or (name.startswith(f'{FROM_NOTION}/') and self._path(name).is_file())}

    def tailored(self, row, name, body):
        """A job's CV that only Notion held. -> True when it is now the job's own, False when it is kept beside the CV's other versions."""
        url = (row.get('url') or '').strip()
        code = job_code(url) if url else ''
        pdf, record = f'cv/tailored/{code}.pdf', f'cv/tailored/{code}.json'
        there = self._path(pdf)
        if not code or not body.startswith(b'%PDF') or (there.exists() and there.read_bytes() != body):
            self.add([(name, body, '')])
            return False
        there.parent.mkdir(parents=True, exist_ok=True)
        _put(there, body)
        if not self._path(record).exists():
            job = {'code': code, 'url': url, 'company': row.get('company') or '', 'title': row.get('title') or ''}
            _put(self._path(record), json.dumps({'job': job, 'fromNotion': True, 'changes': [], 'warnings': [], 'model': '',
                                                 'createdAt': datetime.now(timezone.utc).isoformat()}, ensure_ascii=False).encode())
        self.files += [each for each in (pdf, record) if each not in self.files]
        return True

    def add(self, files):
        """Files the person put on a text's page in Notion [(name, bytes, type)]: kept with the CV's other versions, unless the app has the same file already."""
        have = {_sha(self._path(name).read_bytes()) for name in self.files if self._path(name).is_file()} if files else set()
        for name, body, _ in files:
            if _sha(body) not in have:
                have.add(_sha(body))
                taken = {Path(each).name for each in self.files if each.startswith(f'{FROM_NOTION}/')}
                safe = re.sub(r'[^\w.() -]', '-', Path(name).name)
                place = f'{FROM_NOTION}/{named(taken, safe)}'   # two files of one name are two files
                self._path(place).parent.mkdir(parents=True, exist_ok=True)
                sqlite_rows.write_whole(self._path(place), body)   # whole or not at all: a part would be kept beside the whole at the next try
                self.files.append(place)

    @_from_still
    def copy(self, target, report=lambda entity, done, total: None):
        """Sends what the account lacks or has otherwise, drops what is gone here. -> how many differed: 0 says the account holds exactly this."""
        held, sent, differed = {each['name']: each['sha256'] for each in target.files.list('')}, set(), 0

        def due():
            for at, name in enumerate(list(self.files), 1):
                try:
                    body = self._path(name).read_bytes()
                except FileNotFoundError:   # gone since the app listed it. Not counted here, or every round would; what the account holds of it is dropped below
                    continue
                for piece, part in pieces(name, body):
                    sent.add(piece)
                    if held.get(piece) != _sha(part):
                        yield '', piece, part
                report('files', at, len(self.files))

        differed += sum(1 for _ in _send(target.files, due()))
        for name in set(held) - sent:
            target.files.delete('', name)
            differed += 1
        for key, data in self.settings.items():
            if (target.settings.get(key) or {}) != data:   # the account holds no row without a field
                target.settings.set(key, data)
                differed += 1
        return differed


def _send(files, items):
    """Puts each (app, name, bytes), several at once where the target can (server_files.py); yields once per file stored."""
    if together := getattr(files, 'put_all', None):
        yield from together(items)
    else:
        for item in items:
            files.put(*item)
            yield item


def _put(path, body):
    """Whole or not at all: the engine may be ended mid-write, and half a PDF would go on a form."""
    part = path.with_name(f'{path.name}.private-tmp')   # the app knows the ending as half written (desktop/lib/data-sorted.js): never carried
    part.write_bytes(body)
    part.replace(path)


def _sha(body):
    return hashlib.sha256(body).hexdigest()


def files_here(stores, app_id):
    """A job's files as this computer holds them. The account's own `files` fetches what lacks here, so one deleted in the source would come back from there."""
    return sqlite.Applications.files(stores.sync.stores.applications, app_id) if hasattr(stores, 'sync') else stores.applications.files(app_id)


def job_files_up(stores, report=lambda entity, done, total, **how: None, tally=None):
    """The jobs' files in the account's cache, as the account itself lists them: sends what it lacks, drops what no job has. -> how many differed."""
    report('job_files', 0, 0, reading=True)   # listing and hashing, before the first is sent
    held = {key: sha for key, sha in stores.files.every().items() if key[0]}
    apps = stores.applications.list()
    here = {}
    for at, app in enumerate(apps, 1):
        here.update({(app['id'], name): body for name, body, _ in files_here(stores, app['id'])})
        report('job_files', at, len(apps), reading=True)
    if tally is not None:
        tally.append(len(here))
    names = {app['id']: ' · '.join(filter(None, (app.get('company'), app.get('title')))) for app in apps}
    if big := [': '.join(filter(None, (names[app_id], name))) for (app_id, name), body in here.items() if len(body) > LARGEST]:
        raise TooBig(big)
    due = [key for key, body in here.items() if held.get(key) != _sha(body)]
    for at, _ in enumerate(_send(stores.files, ((*key, here[key]) for key in due)), 1):
        report('job_files', at, len(due))
    gone = set(held) - set(here)
    for key in gone:
        stores.files.delete(*key)
    return len(due) + len(gone)


def job_files_down(stores):
    """Before the account is read as the source: a file another computer added is fetched into this cache, or the move would leave it behind unseen."""
    here = {(app['id'], name): _sha(body) for app in stores.applications.list() for name, body, _ in files_here(stores, app['id'])}
    jobs = {app['id'] for app in stores.applications.list()}
    for (app, name), sha in stores.files.every().items():
        if app in jobs and here.get((app, name)) != sha:   # a deleted job's files stay on the account and belong to nothing
            body = stores.files.get(app, name)
            if body is None or _sha(body) != sha:
                raise OSError('a file of a job could not be read whole')
            stores.applications.attach(app, name, body, mimetypes.guess_type(name)[0] or 'application/octet-stream')
