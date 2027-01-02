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
import json
import os
import sys
import threading
import urllib.error
from pathlib import Path

from .. import paths, sign_of_life
from . import base, move_account, move_cvs, move_fit, move_known, move_own, move_since, open_stores, site_http
from .move_reading import ENTITIES, Reading, _key, _parts_print, _print, _rows, _silent

ROUNDS = 4   # the copy, and a few more for what changed meanwhile; a source that never rests is an incomplete move
CHECK = 3   # the one check: what it found is written, confirmed from the account (what differs sent once more), and confirmed again
TEXT_VARIABLES = ('JOBADABRA_PROFILE_FILE', 'JOBADABRA_ANSWERS_FILE', 'JOBADABRA_KNOWLEDGE_FILE')
MARKER = 'moving-home.json'
CACHE = 'cache'   # --from cache: this computer's copy of the account, as it is (lib/server-move-back.js fromThisCopy)
READ = 'moving-home-read.json'   # move_known.py: an earlier run's whole reading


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
    for done, row in enumerate(reading.ahead(rows) if entity == 'applications' else rows, 1):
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
    extra = set(have) - seen - kept
    ids = {_key(entity, row): row['id'] for row in _rows(target, entity)} if extra else {}
    for key in extra:
        if reading.keeps(ids[key], key if entity == 'matches' else None):
            continue
        changed += 1
        table.drop(key)
    return changed


def _edited(source, reading):
    """The tables' edit times, asked once more before the switch -> {entity: {page: time}} when a page was changed, added or removed since `reading` looked, or was
    edited so shortly before that its time could stand over a later change (that reading asks such a page again, the others are remembered), else None.
    Why (the Coordinator, 2 Jan 2027): with one check, what another computer wrote meanwhile (a job sent) stayed in Notion, and the app could offer that job again."""
    look = getattr(source, 'stamps', None)
    if not look:
        return None
    fresh = {entity: look(entity) for entity in ENTITIES}
    moved = {page: time for table in fresh.values() for page, time in table.items()} != reading.known.stamps
    recent = any(move_known.recent(time, reading.known.at) for table in fresh.values() for time in table.values())
    return fresh if moved or recent or reading.sent_since() else None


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


def _counted(brought, loud, tell, entity, done, total, **how):
    """What is told of a part: its result counts what an earlier reading of this check brought over too (`brought`), so the late one never reads as all the same."""
    if how.get('result'):
        brought[entity] = total = brought.get(entity, 0) + total
        return loud(entity, done, total, **how)
    return tell(entity, done, total, **how)


def _whole_answer(source, target, reading, have, sent, refused, late):
    """What `move` answers when the last comparison found no difference. `refused`: changes the account had refused, sent again by it. `late`: a second reading was made."""
    if late and (unseen := reading.sent_since()):   # sent while the late reading was brought over: never switched to an account that offers it again
        return {'ok': False, 'why': 'differs', 'differs': {'applications': unseen}}
    if refused:   # into the account, the comparison has sent them again
        reading.left.append({'where': 'account', 'what': f'changes it had refused: {refused}'})
    reading.left += [{'where': 'account', 'what': f"a sent job the source no longer has: {target.applications.by_id(key)['title']}"} for key in sent if key in have['applications']]
    account = next((stores for stores in (source, target) if move_account.is_account(stores)), None)
    held = {'held': move_account.counts(account)} if account else {}
    unlisted = {'unlisted': len(reading.unlisted)} if reading.unlisted else {}
    return {'ok': True, **held, **unlisted, 'counts': {entity: len(have[entity]) for entity in ENTITIES}, 'joined': reading.joined, 'left': reading.left}


def _rounds(source, target, report, before, keep, own, jobs_db, live=None, part=None, rounds=ROUNDS, check=False):
    texts = move_account.postings(jobs_db or paths.jobs_db()) if move_account.is_account(target) else None
    refused = sum(move_account.put_refused_aside(stores) for stores in (live, target) if stores and move_account.is_account(stores))
    sent, reading, late, _round, brought = set(), None, None, -1, {}
    last = CHECK if check else rounds
    while (_round := _round + 1) < last:
        if move_account.is_account(target):
            sent.update(move_account.sent_ones(target))
        confirming = reading is not None   # the check's own: the target alone, and the person sees no second check
        loud = functools.partial(report, again=_round + 1) if _round else report
        tell = _silent if confirming else loud   # a late reading is told too: minutes of it must not look like a standstill (2 Jan 2027)

        told = functools.partial(_counted, brought, loud, tell)
        if live or move_account.is_account(target):
            loud('account', 0, 0, reading=True)   # also while confirming: the read of the account is what runs
        _fresh(source, target, live, loud)
        if not confirming:
            reading = Reading(source, before, texts, tell, late)
            reading.known.part = part
        have = {entity: prints(target, entity) for entity in ENTITIES}
        differed = {}
        for entity in (*ENTITIES[1:], 'texts'):
            with _together(target, entity, tell):
                differed[entity] = _copy_changed(reading, target, entity, have[entity], tell, sent if entity == 'applications' else frozenset())
            if check and not confirming:   # compared with the account just read, and what differed is on it
                told(entity, len(reading.texts() if entity == 'texts' else reading.rows(entity)), differed[entity], result=True)
        if not confirming:
            if own:
                own.add(reading.files)
            else:
                reading.left += [{'where': 'profile', 'what': name} for name, _, _ in reading.files]
            move_cvs.bring(source.applications, reading, own)
            tell('files', 0, 0, reading=True)
            keep(reading.known)   # a whole reading, whatever the target lacked: that is told by comparing. Before the files: a file too big stops there, and the next try reads only what changed
        differed['own'] = _files(target, own, told, check and not confirming)
        before = reading.known.now   # the next round reads again only what changed since, as a later run does
        if not any(differed.values()):
            if check and not late and (late := _edited(source, reading)):   # once: what changes after this, the look after the move tells
                reading, last = None, _round + 1 + CHECK
                continue
            return _whole_answer(source, target, reading, have, sent, refused if live else 0, late)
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
    local = args.source == 'sqlite'   # the home is this computer's own database, not an account's copy
    account = '' if local else os.environ.get('JOBADABRA_HOME_ACCOUNT') or os.environ.get('JOBADABRA_ACCOUNT_ID') or ''
    done = move_account.instead_of_a_home(done, os.environ.get('JOBADABRA_DATA_DIR') or paths.DATA, account, local)
    print(json.dumps(done, ensure_ascii=False), flush=True)
    return 0 if done['ok'] else 3


if __name__ == '__main__':
    sys.exit(main())
