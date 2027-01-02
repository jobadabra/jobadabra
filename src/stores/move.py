"""Move the person's home between stores (Notion, this Mac, later the account's database): copy, compare everything, and say whether it is complete.

Owner's rule (1 Jan 2027, ONE-DATABASE.md): an incomplete move switches nothing and deletes nothing. So this only ever reads the source, and answers
`ok` only after a whole comparison found no difference; the caller (desktop/lib) switches the setting then, and leaves the old home alone.
A record keeps its id (`place`), so what points at it still does, and a second run writes only what differs: no journal to trust, and a change made while
the move ran is found by the next comparison. copy.py stays for "Move my data to Notion", whose ids are Notion's.
The target must be empty, or begun by this same move (the marker file): only there may a record the source no longer has be dropped.
CLI: `python -m src.stores.move --from notion --to sqlite --folder NEW` (NEW: the data folder being filled). Exit 0 when complete, 3 when not.
Guards: tests/unit/stores/test_store_move.py (and test_store_move_notion.py, from the Notion stand-in).
"""
import argparse
import contextlib
import functools
import hashlib
import json
import os
import sys
import threading
import urllib.error
from pathlib import Path

from .. import paths, sign_of_life
from . import base, move_account, move_cvs, move_doubles, move_fit, move_flight, move_known, move_own, move_since, open_stores, site_http
from .sqlite_rows import file_name

ROWS = ('events', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs')
ENTITIES = ('texts', 'applications', 'matches', *ROWS)
JOB_FIELDS = {'events': ('app_id',), 'interviews': ('app_id',), 'cron_runs': ('application',)}   # fields that name a job by its id
ROUNDS = 4   # the copy, and a few more for what changed meanwhile; a source that never rests is an incomplete move
CHECK = 3   # the one check: what it found is written, confirmed from the account (what differs sent once more), and confirmed again
TEXT_VARIABLES = ('JOBADABRA_PROFILE_FILE', 'JOBADABRA_ANSWERS_FILE', 'JOBADABRA_KNOWLEDGE_FILE')
MARKER = 'moving-home.json'
CACHE = 'cache'   # --from cache: this computer's copy of the account, as it is (lib/server-move-back.js fromThisCopy)
NOTES = 'Notes from Notion'   # notion_page.py NOTES
READ = 'moving-home-read.json'   # move_known.py: an earlier run's whole reading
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
    return '\n\n'.join(filter(None, [text, *([mark + NOTES] if mark and notes else []), *notes]))


def _parts_print(sections, files):
    listed = [sections, sorted([name, hashlib.sha256(data).hexdigest(), kind] for name, data, kind in files)]
    return hashlib.sha256(json.dumps(listed, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


class Reading:
    """The source read once from its start to its end, each thing once (move_doubles.py), with what the person wrote where no store here has a place for it: on a job it goes to
    the job's notes, all else to the Profile's (`notes`), so nothing stays only in Notion."""

    def __init__(self, stores, before=None, texts=None, report=_silent):
        self.report, self.told = report, (False, 0)
        self.had, self.marks, self.parts = {}, {}, {}   # what was read, so that the check's confirmation asks nothing of the source again
        self.stores, self.left, self.joined, self.notes, self.files = stores, [], [], [], []
        self.posting = texts   # move_account.postings when the target is the account, else None
        self.known = move_known.Known(before, getattr(stores, 'stamps', None), files=getattr(stores, 'files_seen', None), beyond=getattr(stores, 'beyond', None))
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
        self.pages(entity, rows)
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

    def job(self, row):
        """() -> (sections, files) of a job, its files under names every system can write; and their fingerprint, known or read now.
        Asked again (the check's confirmation), only what `wrote` kept is there: a job nothing was written for has no parts here."""
        if row['id'] in self.marks:
            return (lambda: self.parts.get(row['id'])), self.marks[row['id']]
        ids = self.made_of[row['id']]
        was = [self.known.get(app_id) for app_id in ids]
        if all(was) and was[0].get('made_of') == ids:

            def again():   # read because the target differs from what is remembered: remember what is there now, or it differs for good
                parts = self._job_parts(row)
                for app_id in ids:
                    self.known.keep(app_id, parts=_parts_print(*parts))
                return parts
            self.marks[row['id']] = was[0]['parts']
            return again, was[0]['parts']
        parts = self._job_parts(row)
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


def prints(stores, entity):
    """{key: fingerprint} of everything a store we write into holds."""
    if entity == 'texts':
        return {name: text for name in base.TEXTS if (text := stores.texts.get(name))}
    if entity == 'applications':
        table = stores.applications
        return {row['id']: _print(entity, row, [_parts_print(table.sections(row['id']), move_own.files_here(stores, row['id']))]) for row in _rows(stores, entity)}
    return {_key(entity, row): _print(entity, row) for row in _rows(stores, entity)}


def _copy_texts(reading, target, have):
    changed = [(name, text) for name, text in reading.texts().items() if text != have.get(name, '')]
    for name, text in changed:
        target.texts.set(name, text)
    return len(changed)


def _copy_changed(reading, target, entity, have, report, kept=frozenset()):
    """Writes what differs and drops what the source no longer has, but for `kept` (move_account.sent_ones). -> how many records differed."""
    if entity == 'texts':
        return _copy_texts(reading, target, have)
    table, rows, seen, changed = getattr(target, entity), reading.rows(entity), set(), 0
    for done, row in enumerate(rows, 1):
        key, (read, mark) = _key(entity, row), reading.job(row) if entity == 'applications' else (None, None)
        seen.add(key)
        if have.get(key) != _print(entity, row, [mark] if read else ()):
            changed += 1
            parts = read() if read else None
            if parts:
                reading.wrote(row['id'], parts)
            table.place(row)
            if parts and key in have:   # never dropped and made anew: the account deletes no job it holds a send record of, and would keep its own older values (Scout feed coverage, 1 Jan 2027)
                table.only(key, parts[0], [name for name, _, _ in parts[1]])
            for name, markdown in (parts[0] if parts else {}).items():
                table.set_section(key, name, markdown)
            for name, data, kind in (parts[1] if parts else ()):
                table.attach(key, name, data, kind)
        report(entity, done, len(rows))
    for key in set(have) - seen - kept:
        changed += 1
        table.drop(key)
    return changed


def _fresh(source, target, live, report=_silent):
    """A store with a cache (the account's) is read from the account itself before each comparison, else this computer is compared with itself. It raises when a
    change still waits or was refused (src/stores/server.py NotSettled): the move stops, and nothing is switched. `live`: see move_account.apart."""
    if live:
        move_account.level(live, source)
    if move_account.is_account(target):
        target.sync.on_read = lambda entries: report('account', entries, 0, reading=True)
        try:
            target.sync.reload()
        except RuntimeError as error:   # server.NotSettled: what the account would not take is still set aside here: the stop names it
            error.records = move_fit.refused(target)
            raise
        finally:
            target.sync.on_read = None


@contextlib.contextmanager
def _together(stores, entity, report):
    """A table's writes in few calls where each would be one of its own (the account's store), each call told as it is answered."""
    if not hasattr(stores, 'sync'):
        yield
        return
    stores.sync.on_sent = lambda done, total: report(entity, done, total, sending=True)
    try:
        with stores.sync.together():
            yield
    finally:
        stores.sync.on_sent = None


def is_empty(stores):
    """Whether a store holds no text and no row at all: the only target a new move may fill. A failed read raises."""
    return not any(prints(stores, 'texts')) and not any(_rows(stores, entity) for entity in ENTITIES if entity != 'texts')


def move(source, target, begun=False, report=_silent, before=None, keep=lambda known: None, own=None, jobs_db=None, part=None, rounds=ROUNDS, check=False):
    """-> {ok: True, counts: {entity: n}, joined, left} when a whole comparison found both the same; else {ok: False, why, …}. The source is as it was.
    `before`: what an earlier run's `keep` was given (move_known.py): pages unchanged since are not read again.
    `own`: what lies only in the app's folder (move_own.Own), compared like the rest. `jobs_db`: this computer's job data, for the postings' texts.
    `report`: see `_silent`. `rounds`: how many comparisons at most.
    `check`: the source is read once; what that brings over is confirmed from the target alone, and never read from the source a second time. `part`: given what was read so far while a reading runs, so a stopped one is not paid again (move_known.py).
    `joined`: jobs that were there more than once. `left`: what could not come, each named."""
    if hasattr(source, 'every_database') and not source.every_database():
        return {'ok': False, 'why': 'notion ids'}
    if not begun and not is_empty(target):
        return {'ok': False, 'why': 'not empty'}
    try:
        if move_account.is_account(source):
            with move_account.apart(source) as reading:
                return _rounds(reading, target, report, before, keep, own, jobs_db, live=source, part=part, rounds=rounds, check=check)
        return _rounds(source, target, report, before, keep, own, jobs_db, part=part, rounds=rounds, check=check)
    except move_own.TooBig as big:
        return {'ok': False, 'why': 'too big', 'files': big.names}


def _files(target, own, report, checking=False):
    """The files the account holds beside its rows. -> how many differed. `checking`: the check tells each part's result (_print_step)."""
    mine, jobs, tally = own.copy(target, report) if own else 0, 0, []
    if checking and own:
        report('files', len(own.files), mine, result=True)
    if move_account.is_account(target):
        jobs = move_own.job_files_up(target, report, tally)
        if checking:
            report('job_files', tally[0], jobs, result=True)
    return mine + jobs


def _rounds(source, target, report, before, keep, own, jobs_db, live=None, part=None, rounds=ROUNDS, check=False):
    texts = move_account.postings(jobs_db or paths.jobs_db()) if move_account.is_account(target) else None
    refused = sum(move_account.put_refused_aside(stores) for stores in (live, target) if stores and move_account.is_account(stores))
    sent, reading = set(), None
    for _round in range(CHECK if check else rounds):
        if move_account.is_account(target):
            sent.update(move_account.sent_ones(target))
        confirming = reading is not None   # the check's own: the target alone, and the person sees no second check
        loud = functools.partial(report, again=_round + 1) if _round else report
        tell = _silent if confirming else loud
        if live or move_account.is_account(target):
            loud('account', 0, 0, reading=True)   # also while confirming: the read of the account is what runs
        _fresh(source, target, live, loud)
        if not confirming:
            reading = Reading(source, before, texts, tell)
            reading.known.part = part
        have = {entity: prints(target, entity) for entity in ENTITIES}
        differed = {}
        for entity in (*ENTITIES[1:], 'texts'):
            with _together(target, entity, tell):
                differed[entity] = _copy_changed(reading, target, entity, have[entity], tell, sent if entity == 'applications' else frozenset())
            if check and not confirming:   # compared with the account just read, and what differed is on it
                tell(entity, len(reading.texts() if entity == 'texts' else reading.rows(entity)), differed[entity], result=True)
        if not confirming:
            if own:
                own.add(reading.files)
            else:
                reading.left += [{'where': 'profile', 'what': name} for name, _, _ in reading.files]
            move_cvs.bring(source.applications, reading, own)
            tell('files', 0, 0, reading=True)
            keep(reading.known)   # a whole reading, whatever the target lacked: that is told by comparing. Before the files: a file too big stops there, and the next try reads only what changed
        differed['own'] = _files(target, own, tell, check and not confirming)
        before = reading.known.now   # the next round reads again only what changed since, as a later run does
        if not any(differed.values()):
            if refused and live:   # into the account, the comparison has sent them again
                reading.left.append({'where': 'account', 'what': f'changes it had refused: {refused}'})
            reading.left += [{'where': 'account', 'what': f"a sent job the source no longer has: {target.applications.by_id(key)['title']}"} for key in sent if key in have['applications']]
            account = next((stores for stores in (source, target) if move_account.is_account(stores)), None)
            held = {'held': move_account.counts(account)} if account else {}
            return {'ok': True, **held, 'counts': {entity: len(have[entity]) for entity in ENTITIES}, 'joined': reading.joined, 'left': reading.left}
        if not check:
            reading = None
    return {'ok': False, 'why': 'differs', 'differs': {entity: count for entity, count in differed.items() if count}}


def _begun(marker, names):
    """Whether this same move filled the target before; else notes that it does now (once the target proved empty)."""
    try:
        return json.loads(marker.read_text()) == names
    except (OSError, ValueError):
        return False


def _keep(folder, known):
    move_known.save(folder / READ, known)
    below = known.below()   # their own time does not tell what changed under them: the later look says so instead of "nothing"
    (folder / move_since.STAMPS).write_text(json.dumps({**known.stamps, **({move_since.BELOW: below} if below else {})}), encoding='utf-8')


def _print_step(entity, done, total, reading=False, again=0, sending=False, result=False):
    """One line the app reads (desktop/lib/home-move.js STEP): numbers and a part's name, nothing of the person's. `result`: how many were checked and how many differed."""
    if result:
        print(f'result {entity} {done} {total}', flush=True)
        return
    verb = 'reading' if reading else 'sending' if sending else 'moving'
    print(f"{f'again {again} ' if again else ''}{verb} {entity} {done}/{total}", flush=True)


def _named(run, named=True):
    """`run()`'s answer; a stop the window has its own words for ('offline', 'busy') is answered as one, every other failure raises as before."""
    try:
        return run()
    except Exception as error:  # noqa: BLE001 — anything not named below raises as it was
        if records := getattr(error, 'records', None):
            return {'ok': False, 'why': 'refused', 'records': records}
        if not isinstance(error, (site_http.NoLine, site_http.TooMany, urllib.error.URLError)):
            raise
        why = 'busy' if isinstance(error, site_http.TooMany) or getattr(error, 'code', None) == 429 else None if isinstance(error, urllib.error.HTTPError) else 'offline'
        if not why or not named:
            raise
        print(f'the move stopped: {type(error).__name__}', file=sys.stderr)
        return {'ok': False, 'why': why}


def _end_with_app():
    """The app holds this engine's input open and writes nothing: its end means the app is gone, however it went. Ends at once, with no `finally`, so nothing queued is sent by an
    engine nobody watches. Why (2 Jan 2027): one outlived its app by 87 s and kept writing. The move starts no process of its own, which on Windows could stall on the same input."""
    while os.read(0, 4096):
        pass
    os._exit(1)


def main(argv=None):
    parser = argparse.ArgumentParser(description='Move the person\'s data to another store and compare it.')
    parser.add_argument('--from', dest='source', required=True)
    parser.add_argument('--to', required=True)
    parser.add_argument('--folder', required=True, help='the data folder being filled; for a store elsewhere, where the move keeps its marker')
    parser.add_argument('--own', help='a JSON file {root, files, settings}: what of the app\'s folder goes too (move_own.py)')
    parser.add_argument('--rounds', type=int, default=ROUNDS, help='how many comparisons at most (the app gives the copy in the open fewer than the one in the pause)')
    parser.add_argument('--check', action='store_true', help='the one check before the switch: see move()')
    parser.add_argument('--ahead', help='the folder of a reading made before the move (move_ahead.py)')
    args = parser.parse_args(argv)
    if os.environ.get('JOBADABRA_ENDS_WITH_APP'):
        threading.Thread(target=_end_with_app, daemon=True).start()
    if args.source == args.to:
        parser.error('--from and --to are the same store')
    folder = Path(args.folder)
    source = move_account.cache_only(os.environ) if args.source == CACHE else open_stores({**os.environ, 'JOBADABRA_STORE': args.source})
    target = open_stores({**{k: v for k, v in os.environ.items() if k not in TEXT_VARIABLES}, 'JOBADABRA_DATA_DIR': str(folder), 'JOBADABRA_STORE': args.to})
    names, marker = {'from': args.source, 'to': args.to}, folder / MARKER
    begun = _begun(marker, names)
    if not begun and is_empty(target):
        folder.mkdir(parents=True, exist_ok=True)
        marker.write_text(json.dumps(names))
    ahead = move_known.load(Path(args.ahead) / READ) if args.ahead else {}
    with sign_of_life.said():
        done = _named(lambda: move(source, target, begun, _print_step,
                    {**ahead, **(move_known.load(folder / READ) if begun else {})}, lambda known: _keep(folder, known), move_own.Own.read(args.own) if args.own else None,
                    part=lambda found: move_known.save(folder / READ, found), rounds=args.rounds, check=args.check),
                      args.to == 'server')   # the window of the way there has words for them; the other moves answer as before
    done = move_account.instead_of_a_home(done, os.environ.get('JOBADABRA_DATA_DIR') or paths.DATA,
                                            os.environ.get('JOBADABRA_HOME_ACCOUNT') or os.environ.get('JOBADABRA_ACCOUNT_ID') or '')
    print(json.dumps(done, ensure_ascii=False), flush=True)
    return 0 if done['ok'] else 3


if __name__ == '__main__':
    sys.exit(main())
