"""One reading of a move's source from its start to its end, and the fingerprints both sides are compared by (a pure part of src/stores/move.py)."""
import contextlib
import functools
import hashlib
import json
import threading
from pathlib import Path

from ..profile_notes import headings_under
from . import base, move_account, move_doubles, move_fit, move_flight, move_known
from .sqlite_rows import file_name

ROWS = ('events', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs')
ENTITIES = ('texts', 'applications', 'matches', *ROWS)
JOB_FIELDS = {'events': ('app_id',), 'interviews': ('app_id',), 'cron_runs': ('application',)}   # fields that name a job by its id
NOTES = 'Notes from Notion'   # notion_page.py NOTES
NEWEST_FIRST = ('insights', 'agent_runs', 'cron_runs')   # how every store lists these


def _silent(entity, done, total, reading=False, again=0, sending=False, **how):
    """What `move` tells while it works, for nobody. `reading`: the source is being read, `total` 0 while its length is not known yet; else so many of its records are
    compared and written. `sending`: so many of a part's queued changes have reached the account. `again`: a later round's number (2, 3, …), which compares everything
    once more. Why (2 Jan 2027): only written records were told, so the window stood still for minutes at the finished part while the next one was read."""


def _rows(stores, entity, known=None, seen=lambda done, total: None, read=None):
    """Every record whole, the oldest first (a store on this Mac lists them in the order they were written). A table whose list leaves something out says so
    with `whole(id)`: Notion's leaves out what is on a record's page. Why (1 Jan 2027, the first try on the stand-in): from the lists, both sides agreed
    that every interview had no transcript, and the move called itself complete."""
    table = getattr(stores, entity)
    found = table.list(active=None) if entity == 'employers' else getattr(table, 'listed', table.list)()
    if hasattr(table, 'whole'):
        whole, asked = [], ((row['id'], known and known.get(row['id'])) for row in found)
        once = stores.one_reading() if hasattr(stores, 'one_reading') else contextlib.nullcontext
        fetch = lambda page: _whole(table, page[0], page[1], read, once)
        for (row_id, was), (row, left) in move_flight.ordered(asked, fetch, getattr(stores, 'at_once', 1)):
            whole.append(row)
            new = {**({} if was else {'row': row}), **({} if left is None else {'left': left})}
            if known and new:   # in one go: a stopped reading never keeps a row without what else is on its page
                known.keep(row_id, **new)
            seen(len(whole), len(found))
        found = whole
    found = [move_fit.exact(row) for row in found]
    return found[::-1] if entity in NEWEST_FIRST else found


def _whole(table, row_id, was, read, once):
    """A page to its end, as a worker fetches it: (the row with what is on its page, what else is there or None when `was` or nobody has it)."""
    with once():   # the row and what else is on its page come from one reading of the page
        row = was['row'] if was else table.whole(row_id)
        if row is None:
            raise LookupError(f'{row_id} was listed and cannot be read')   # never taken for deleted: the move stops
        left = read(_without_page_text(move_fit.exact(row))) if read and 'left' not in (was or {}) else None
    return row, left


def _sends(rows):
    """{job id: (stage, date applied)}: what says whether it was sent."""
    return {row['id']: (row.get('stage') or '', row.get('applied_on') or '') for row in rows}


def _data(row):
    """An agent run's `fields.data`, {} when it is not an object."""
    data = (row.get('fields') or {}).get('data')
    return data if isinstance(data, dict) else {}


def _without_page_text(row):
    """`row` for the search for what the person typed: the words kept with the record still go to the notes, where they show."""
    data = _data(row)
    if 'page_text' not in data:
        return row
    return {**row, 'fields': {**row['fields'], 'data': {name: value for name, value in data.items() if name != 'page_text'}}}


def _named_row(row):
    said = row.get('fields') if isinstance(row.get('fields'), dict) else {}
    return ' · '.join(filter(None, (row.get('title') or row.get('name') or row.get('kind'), row.get('company') or said.get('company'), row.get('at') or row.get('url')))) or row['id']


def _key(entity, row):
    """What a record is known by on both sides. A match's id is each store's own: its job's link is the key."""
    return base.row_key(row) if entity == 'matches' else row['id']


def _print(entity, row, parts=()):
    """A record's fingerprint: every field as it is, and for a job its sections and the bytes of its files."""
    kept = {k: '' if v is None else v for k, v in row.items() if not (entity == 'matches' and k == 'id')}   # the account gives nothing back as ''
    return hashlib.sha256(json.dumps([kept, *parts], sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def _noted(text, notes, mark=''):
    """`text` with `notes` after it; `mark`: under a heading of their own."""
    return '\n\n'.join(filter(None, [text, *([mark + NOTES] if mark and notes else []), *map(headings_under, notes)]))


def _parts_print(sections, files):
    listed = [sections, sorted([name, hashlib.sha256(data).hexdigest(), kind] for name, data, kind in files)]
    return hashlib.sha256(json.dumps(listed, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


class Reading:
    """The source read once from its start to its end, each thing once (move_doubles.py), with what the person wrote where no store here has a place for it: on a job it goes to
    the job's notes, all else to the Profile's (`notes`), so nothing stays only in Notion."""

    def __init__(self, stores, before=None, texts=None, report=_silent, stamps=None):
        """`stamps`: the tables' edit times where they were just asked (move.py's look before the switch), so they are not asked again."""
        self.report, self.told = report, (False, 0)
        self.had, self.marks, self.parts = {}, {}, {}   # what was read, so that the check's confirmation asks nothing of the source again
        self.fetched = {}   # {job id: its pages' parts}, asked for ahead of `job` (`ahead`)
        self.stores, self.left, self.joined, self.notes, self.files = stores, [], [], [], []
        self.posting = texts   # move_account.postings when the target is the account, else None
        self.listed, self.gone, self.unlisted = set(), {}, set()   # page ids a list returned; what Notion said of one none returned; those kept
        self.known = move_known.Known(before, stamps.__getitem__ if stamps else getattr(stores, 'stamps', None), files=getattr(stores, 'files_seen', None), beyond=getattr(stores, 'beyond', None))
        self.made_of, self.now, self.jobs = {}, {}, []
        self.typed = stores.typed_by_hand() if hasattr(stores, 'typed_by_hand') else None
        self.columns = stores.own_columns(self.known.first) if hasattr(stores, 'own_columns') else {}

    def _leave(self, where, what):
        self.notes.extend(f'**{where}**\n\n{item}' for item in what)

    def _start(self, entity):
        """Told before the first request, so the part's name shows at once."""
        self.told = (False, 0)
        self.report(entity, 0, 0, reading=True)

    def _seen(self, entity, done, total=0):
        """How far the reading of a part is. A table is asked more than once (its last edits, its rows, their pages): the count never goes back."""
        if (bool(total), done) > self.told:
            self.told = (bool(total), done)
            self.report(entity, done, total, reading=True)

    @contextlib.contextmanager
    def _listing(self, entity):
        """Counts a Notion table's rows as its pages of a hundred arrive."""
        tracker = getattr(self.stores.applications, 'tracker', None)
        if tracker is None:
            yield
            return
        mine = threading.get_ident()
        tracker.on_rows = lambda count: threading.get_ident() == mine and self._seen(entity, count)   # a worker's own lists are not the part's rows
        try:
            yield
        finally:
            del tracker.on_rows

    def keeps(self, row_id, key=None):
        """Whether an account record this reading lacks stays there. A list that shifts while it is read can skip a row, so Notion is asked for the page itself: it goes
        only when Notion says it is gone or in the trash. A page a list did return was joined with another or changed its link, and goes."""
        ask = getattr(self.stores, 'gone', None)
        if not ask:
            return False
        if key is not None:   # a found job: Notion is asked for the page a reading saw it on, never by the account's own id
            row_id = next((page for seen in (self.known.now, self.known.before) for page, found in seen.items() if found.get('key') == key), None)
            if row_id is None:
                self.unlisted.add(key)
                return True
        if row_id in self.listed:
            return False
        if row_id not in self.gone:
            try:
                self.gone[row_id] = ask(row_id)
            except Exception:  # noqa: BLE001 — anything but Notion saying so keeps the record
                self.gone[row_id] = False
        if not self.gone[row_id]:
            self.unlisted.add(row_id)
        return not self.gone[row_id]

    def sent_since(self):
        """How many jobs the source now shows with another stage or date applied than this reading saw, new and gone ones too. By value, from the list alone:
        edit times are told to the minute, so they can stand still over a change."""
        table = self.stores.applications
        now = _sends(map(move_fit.exact, getattr(table, 'listed', table.list)()))
        return sum(now.get(job) != self.sends.get(job) for job in {*now, *self.sends})

    def texts(self):
        if 'texts' not in self.had:
            self.had['texts'] = self._texts()
        return self.had['texts']

    def rows(self, entity):
        if entity not in self.had:
            self.had[entity] = self._table(entity)
        return self.had[entity]

    def _texts(self):
        """Read last: the Profile ends with the notes of every other page."""
        self._start('texts')
        self.known.look('texts')   # only for after the move (move_since.py): the texts themselves are read every time
        table, found = self.stores.texts, {}
        for name in base.TEXTS:
            found[name], left, files = table.page(name) if hasattr(table, 'page') else (table.get(name), [], [])
            self._leave(name, left)
            self.files += files
            self._seen('texts', len(found), len(base.TEXTS))
        found['profile'] = _noted(found['profile'], self.notes, '## ')
        return {name: move_fit.lines(text) for name, text in found.items()}

    def _table(self, entity):
        self._start(entity)
        with self._listing(entity):
            self.known.look(entity)
            read = None if entity == 'applications' else self._reader(entity)   # a job's page is read whole in job()
            rows = _rows(self.stores, entity, self.known, functools.partial(self._seen, entity), read)
        self.listed.update(row['id'] for row in rows)
        if entity == 'applications':
            self.sends = _sends(rows)
        self.pages(entity, rows)
        if entity == 'matches':   # the account's id of a found job is made from its link: which page it is on is kept for `keeps`
            for row in rows:
                if row['id'] in self.known.now:
                    self.known.now[row['id']]['key'] = base.row_key(row)
        if entity == 'agent_runs':
            self.left += [{'where': entity, 'kind': 'page_text', 'what': f'{_named_row(row)}: its field table could not be read, its words are kept with the record'}
                          for row in rows if 'page_text' in _data(row)]
        if entity == 'applications':
            rows, self.made_of, self.joined = move_doubles.jobs(rows)
            self.jobs = rows
            self.now = {old: kept for kept, olds in self.made_of.items() for old in olds}
        elif entity in ('matches', 'employers'):
            rows = getattr(move_doubles, entity)(rows)
        if entity == 'matches':
            rows = [move_account.match(row, self.posting) for row in rows]
        if self.posting is not None:   # into the account
            rows = [move_fit.fitted(entity, row, self._leave) for row in rows]
        for field in JOB_FIELDS.get(entity, ()):   # what pointed at a joined row points at the one that stayed
            rows = [{**row, field: self.now.get(row[field], row[field])} for row in rows]
        return rows

    def _reader(self, entity):
        return getattr(getattr(self.stores, entity), 'left', None) or (self.typed.left if self.typed else None)

    def pages(self, entity, rows):
        """What is on the rows' own pages and in none of their fields. Every row, a double too: each has a page of its own."""
        left = self._reader(entity)
        asked = ((row, self.known.get(row['id']) or self.known.now.get(row['id'], {})) for row in rows if left and entity != 'applications')   # a job's page is read whole in job()
        fetch = lambda page: page[1]['left'] if 'left' in page[1] else left(_without_page_text(page[0]))
        for at, ((row, was), found) in enumerate(move_flight.ordered(asked, fetch, getattr(self.stores, 'at_once', 1)), 1):
            if 'left' not in was:
                self.known.keep(row['id'], left=found)
            self._leave(' · '.join(filter(None, (row.get('title') or row.get('name') or row.get('kind'), row.get('company'), row.get('at')))) or entity, [*found, *self.columns.get(row['id'], ())])
            if pictures := self.known.pictures(row['id']):
                self.left.append({'where': entity, 'kind': 'page_files', 'what': f"{_named_row(row)}: {pictures} pictures or files stay on its page in Notion, https://www.notion.so/{row['id'].replace('-', '')}"})
            self._seen(entity, at, len(rows))

    def _remembered(self, row_id):
        """The job's fingerprint from an earlier reading, None when its pages must be read."""
        ids = self.made_of[row_id]
        was = [self.known.get(app_id) for app_id in ids]
        return was[0]['parts'] if all(was) and was[0].get('made_of') == ids else None

    def ahead(self, rows):
        """`rows`, each handed on with its pages already asked for, several jobs at a time (move_flight.py). Why (2 Jan 2027): jobs' pages were read one after
        another, 1.2 requests a second where Notion allows about 3. A worker only fetches; `job` records, on this thread, in the list's order."""
        once = self.stores.one_reading() if hasattr(self.stores, 'one_reading') else contextlib.nullcontext
        asked = ((row, row['id'] not in self.marks and self._remembered(row['id']) is None) for row in rows)

        def fetch(job):
            with once():
                return self._job_parts(job[0]) if job[1] else None
        for (row, _), parts in move_flight.ordered(asked, fetch, getattr(self.stores, 'at_once', 1)):
            if parts is not None:
                self.fetched[row['id']] = parts
            yield row
            self.fetched.pop(row['id'], None)

    def job(self, row):
        """() -> (sections, files) of a job, its files under names every system can write; and their fingerprint, known or read now.
        Asked again (the check's confirmation), only what `wrote` kept is there: a job nothing was written for has no parts here."""
        if row['id'] in self.marks:
            return (lambda: self.parts.get(row['id'])), self.marks[row['id']]
        ids, remembered = self.made_of[row['id']], self._remembered(row['id'])
        if remembered is not None:

            def again():   # read because the target differs from what is remembered: remember what is there now, or it differs for good
                parts = self._job_parts(row)
                for app_id in ids:
                    self.known.keep(app_id, parts=_parts_print(*parts))
                return parts
            self.marks[row['id']] = remembered
            return again, remembered
        parts = self.fetched.pop(row['id'], None) or self._job_parts(row)
        mark = self.marks[row['id']] = _parts_print(*parts)
        for app_id in ids:
            self.known.keep(app_id, made_of=ids, parts=mark)
        return lambda: parts, mark

    def wrote(self, row_id, parts):
        self.parts[row_id], self.marks[row_id] = parts, _parts_print(*parts)

    def _job_parts(self, row):
        """(sections, files) of its pages, what no section holds in its notes."""
        table, pages, unread = self.stores.applications, [], []
        for app_id in self.made_of[row['id']]:
            sections, files, left = table.page(app_id) if hasattr(table, 'page') else (table.sections(app_id), table.files(app_id), [])
            unread += [*left, *self.columns.get(app_id, ())]
            pages.append((sections, [(file_name(Path(name).name), data, kind) for name, data, kind in files]))
        sections, files = move_doubles.parts(pages)
        return ({**sections, NOTES: _noted(sections.get(NOTES, ''), unread)} if unread else sections), files
