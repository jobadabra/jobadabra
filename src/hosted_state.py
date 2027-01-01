"""The cloud search's state (a tar of data/) packed for our server, kept under the size it accepts.

Why (1 Jan 2027): a state over the server's limit was answered 413 on every run, nothing said how large it was, and the refusal replaced the run's own reason.
Over TARGET, what a later run gets again without asking the AI is left out, from a copy: files downloaded again, and the posting text of closed jobs nobody acted on.
Never a job's row (it says the job was seen), a score, an AI answer, or tracker.sqlite (the person's records). Still over STATE_MAX, nothing is sent.
Tests: tests/unit/engine/test_hosted_state.py."""
import io
import sqlite3
import tarfile
import tempfile
import time
from contextlib import closing
from pathlib import Path

from . import jobs_file, store

MB = 1024 * 1024
STATE_MAX = 50 * MB   # jobadabra-web api/hosted-state.js STATE_MAX: a larger state is refused
TARGET = 40 * MB      # over this the copy is trimmed, so a run's new jobs still fit
REFETCHED = ('data/cache', 'data/discovery-cache', 'data/employer_index.json')   # downloaded or built again when missing
JOBS = 'jobs.sqlite'


class TooLarge(ValueError):
    pass


def _tar(folder, folded, skip=(), swap=None):
    """data/ as a gzip tar, without the reports and `skip`; `swap` is a trimmed copy sent in place of jobs.sqlite."""
    buffer = io.BytesIO()
    data = folder / 'data'
    swapped = [f'data/{JOBS}', f'data/{JOBS}-wal', f'data/{JOBS}-shm'] if swap else []

    def keep(info):
        left = '/reports' in info.name or jobs_file.left_out(info.name, folded) or info.name in swapped or any(info.name == path or info.name.startswith(f'{path}/') for path in skip)
        return None if left else info
    with tarfile.open(fileobj=buffer, mode='w:gz', compresslevel=6) as tar:   # 9 takes far longer for a little less: the save runs after the search, near the runner's limit
        if data.exists():
            tar.add(data, arcname='data', filter=keep)
        if swap:
            tar.add(swap, arcname=f'data/{JOBS}')
    return buffer.getvalue()


def _trimmed(source, target):
    """A copy of jobs.sqlite at `target` without the posting text of closed jobs nobody acted on. -> how many texts were left out."""
    with closing(sqlite3.connect(source, timeout=10)) as old, closing(sqlite3.connect(target)) as copy:
        old.backup(copy)
        tables = {row[0] for row in copy.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not {'jobs', 'applications'} <= tables or 'text_trimmed' not in {row[1] for row in copy.execute('PRAGMA table_info(jobs)')}:
            return 0
        closed = ','.join('?' * len(store.NOT_OPEN))
        # an open job keeps its text: the scorer compares it, and a changed text is scored again; one that reopens is read again (text_trimmed, describe.backfill)
        count = copy.execute(f"""UPDATE jobs SET description=NULL, text_trimmed=1 WHERE state IN ({closed}) AND description IS NOT NULL AND COALESCE(notes, '') != 'imported'
            AND id NOT IN (SELECT job_id FROM applications WHERE status NOT IN ('unreviewed', 'dismissed'))""", store.NOT_OPEN).rowcount
        copy.commit()
        copy.execute('VACUUM')
    return count


def _sizes(folder):
    """Names and sizes only: the largest files, and each database's largest tables, so the next trim is chosen from numbers."""
    data = folder / 'data'
    files = sorted(((path.stat().st_size, path) for path in data.rglob('*') if path.is_file()), reverse=True)
    said = [f'{path.relative_to(data).as_posix()} {size / MB:.1f} MB' for size, path in files[:6]]
    for path in sorted(data.glob('*.sqlite')):
        try:
            with closing(sqlite3.connect(path, timeout=10)) as db:
                tables = []
                for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall():
                    columns = [row[1] for row in db.execute(f'PRAGMA table_info("{name}")')]
                    total = ' + '.join(f'COALESCE(LENGTH(CAST("{column}" AS BLOB)), 0)' for column in columns)
                    rows, size = db.execute(f'SELECT COUNT(*), COALESCE(SUM({total}), 0) FROM "{name}"').fetchone()
                    tables.append((size, name, rows))
            said.append(f'{path.name}: ' + ', '.join(f'{name} {size / MB:.1f} MB in {rows} rows' for size, name, rows in sorted(tables, reverse=True)[:6]))
        except sqlite3.Error as error:
            said.append(f'{path.name}: not measured ({type(error).__name__})')
    return '; '.join(said)


def pack(folder, limit=STATE_MAX, target=TARGET):
    """The bytes to send. Raises TooLarge when even the trimmed copy is over `limit`."""
    started = time.monotonic()
    folded = jobs_file.checkpoint(folder / 'data')   # each SQLite file whole, its WAL log folded in (src/jobs_file.py)
    blob = _tar(folder, folded)
    print(f'hosted run: state {len(blob) / MB:.1f} MB of {limit / MB:.0f}')
    if len(blob) <= target:
        return blob
    print(f'hosted run: state sizes: {_sizes(folder)}')
    with tempfile.TemporaryDirectory() as temp:
        copy, jobs = Path(temp) / JOBS, folder / 'data' / JOBS
        texts = _trimmed(jobs, copy) if jobs.exists() else 0
        blob = _tar(folder, folded, REFETCHED, copy if copy.exists() else None)
    print(f'hosted run: state trimmed to {len(blob) / MB:.1f} MB ({texts} closed postings\' text and what is fetched again left out, {time.monotonic() - started:.0f} s)')
    if len(blob) > limit:
        raise TooLarge(f'the state is {len(blob) / MB:.0f} MB, over the {limit / MB:.0f} MB our server keeps')
    return blob
