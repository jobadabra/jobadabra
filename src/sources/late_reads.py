"""Answers kept for the next search (owner, 26 Oct 2026: "We want a soft stop. And next one to continue/start properly without redoing the same job"):
- a read still open at a timed search's cut is not waited for and not killed: when it ends, its answer (an employer site's jobs, a job board's page result) is kept
  here, and the next search takes it instead of asking the site again. A board whose other ways were cut keeps its page result here too, so the next search goes up
  its ladder from it.
- the sites a scheduled search's extra two minutes read (src/sources/read_ahead.py).
One file per answer (data/late_reads/): Why (14 Dec 2026): one shared file was written whole for every answer kept or taken, and hundreds wait here now.
An answer older than its hours (MAX_HOURS, or what `keep` was given) is dropped (the site may have changed). Tests: tests/unit/ai/test_three_minutes_resume.py,
tests/unit/sources/test_late_reads.py."""
import gzip
import hashlib
import json
import os
import zlib
from datetime import datetime, timedelta, timezone

from .. import paths

FOLDER = 'late_reads'
OLD_FILE = 'late_reads.json'   # the one shared file until 14 Dec 2026; remove when: no install older than that is left
MAX_HOURS = 6   # as feed_facts.FRESH_HOURS: a list read this recently is not read again


def _file(kind, key):
    return paths.DATA / FOLDER / (hashlib.sha256(f'{kind}\n{key}'.encode()).hexdigest()[:32] + '.json.gz')


def _fresh(kept, now=None):
    try:
        return (now or datetime.now(timezone.utc)) - datetime.fromisoformat(kept['at']) < timedelta(hours=kept.get('hours') or MAX_HOURS)
    except (KeyError, TypeError, ValueError, AttributeError):
        return False


def _read(path):
    try:
        return json.loads(gzip.decompress(path.read_bytes()))
    except (OSError, ValueError, EOFError, zlib.error):
        return None


def keep(kind, key, answer, now=None, hours=MAX_HOURS):
    """Keep `answer` (JSON) for the next search's read of `key` (kind: 'employer' or 'board'), for `hours`. Called from the reading thread itself."""
    now = now or datetime.now(timezone.utc)
    at, until = now.isoformat(timespec='seconds'), (now + timedelta(hours=hours)).timestamp()
    path = _file(kind, key)
    part = path.with_suffix(f'.{os.getpid()}.part')
    try:   # whole or not at all: the process may end while a late read writes (src/run_exit.py)
        path.parent.mkdir(parents=True, exist_ok=True)
        text = json.dumps({'kind': kind, 'key': key, 'at': at, 'hours': hours, 'answer': answer}, ensure_ascii=False, default=str)
        part.write_bytes(gzip.compress(text.encode(), compresslevel=1))   # 1,150 sites were 158 MB as text (measured 14 Dec 2026)
        os.utime(part, (until, until))   # read by has()
        os.replace(part, path)
    except OSError:
        pass


def has(kind, key, now=None):
    """An answer for `key` waits here and is not too old to be taken. The file's date says until when (`keep` sets it): hundreds are asked as a search starts, none is opened."""
    try:
        return _file(kind, key).stat().st_mtime > (now or datetime.now(timezone.utc)).timestamp()
    except OSError:
        return False


def take(kind, key, now=None):
    """The kept answer for `key`, removed; None when there is none or it is too old."""
    path = _file(kind, key)
    kept = _read(path)
    if kept is None:
        return None
    path.unlink(missing_ok=True)
    return kept.get('answer') if _fresh(kept, now) else None


def prune(now=None):
    """Delete what is too old to be taken, and the old shared file."""
    (paths.DATA / OLD_FILE).unlink(missing_ok=True)
    folder = paths.DATA / FOLDER
    for path in folder.glob('*.json.gz') if folder.is_dir() else []:
        if not _fresh(_read(path), now):
            path.unlink(missing_ok=True)


def when_done(future, kind, key, answer_of):
    """Keep the future's answer when it ends (answer_of(result) -> JSON, or None to keep nothing); a failed read keeps nothing."""
    def done(finished):
        try:
            answer = answer_of(finished.result())
        except Exception:  # noqa: BLE001 — a failed late read: the next search asks the site itself
            return
        if answer is not None:
            keep(kind, key, answer)
    future.add_done_callback(done)
