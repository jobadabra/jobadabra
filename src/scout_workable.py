"""The central scout's daily read of Workable's public XML feed, counting only: how many of our Workable employers are in it. Nothing from it is kept.
Why (1 Jan 2027): Workable's own feed answers 429 to every per-employer read from CI, so ~823 employers are never read; their help pages offer this
feed of all their jobs to job boards, once an hour at most, compressed only (https://help.workable.com/hc/en-us/articles/4420464031767). The owner
said yes through the coordinator: once a day, honest name, and employers may see Jobadabra as the source. Publishing what it finds is a later step.
One request, never retried: any refusal or failure waits for the next day.
Tests: tests/unit/engine/test_scout_workable.py."""
import gzip
import time
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date

from .sources.ats import USER_AGENT

URL = 'https://www.workable.com/boards/workable.xml'
NEED_S = 120                  # less of the job left than this: not today's read, a later run's
MAX_BYTES = 3 * 1024 ** 3     # unpacked; ~870 MB on 1 Jan 2027


class _Stream:
    """`source` read through: counts its bytes and stops at the run's deadline or a size no real feed has."""

    def __init__(self, source, deadline, limit):
        self.source, self.deadline, self.limit, self.bytes = source, deadline, limit, 0

    def read(self, size=-1):
        if time.monotonic() > self.deadline:
            raise TimeoutError('the run had no more time for it')
        data = self.source.read(size)
        self.bytes += len(data)
        if self.bytes > self.limit:
            raise ValueError(f'more than {self.limit // 1024 ** 2} MB unpacked')
        return data


class _Head:
    """A stream with its first bytes put back, so gzip can be told from plain XML."""

    def __init__(self, source):
        self.source, self.head = source, source.read(2)

    def read(self, size=-1):
        if not self.head:
            return self.source.read(size)
        if 0 <= size < len(self.head):
            head, self.head = self.head[:size], self.head[size:]
            return head
        head, self.head = self.head, b''
        return head + self.source.read(size - len(head) if size >= 0 else size)


def name_key(name):
    """A company name for matching: the same letters and digits, whatever the case, spacing or punctuation."""
    return ''.join(c for c in unicodedata.normalize('NFKC', name or '').casefold() if c.isalnum())


def _memory_mb():
    """This process's memory now, in MB; None where the system does not say (not Linux)."""
    try:
        with open('/proc/self/status', encoding='ascii') as status:
            return next(int(line.split()[1]) // 1024 for line in status if line.startswith('VmRSS:'))
    except (OSError, StopIteration):
        return None


def count(response, ours, deadline, limit=MAX_BYTES):
    """-> the feed's counts, read as it arrives. `ours`: name keys of our Workable employers."""
    packed = _Stream(response, deadline, limit)
    head = _Head(packed)
    plain = _Stream(gzip.GzipFile(fileobj=head) if head.head == b'\x1f\x8b' else head, deadline, limit)
    jobs, named, found, ours_jobs, root, peak = 0, set(), set(), 0, None, _memory_mb()
    for event, element in ET.iterparse(plain, events=('start', 'end')):
        if root is None:
            root = element
        if event != 'end' or element.tag != 'job':
            continue
        jobs += 1
        key = name_key(element.findtext('company'))
        named.add(key)
        if key in ours:
            found.add(key)
            ours_jobs += 1
        root.clear()   # the feed is ~870 MB: a read job is let go
        if peak and not jobs % 2000:
            peak = max(peak, _memory_mb() or 0)
    named.discard('')
    return {'jobs': jobs, 'employers': len(named), 'found': len(found), 'found_jobs': ours_jobs, 'packed': packed.bytes, 'plain': plain.bytes, 'peak': peak}


def _due(db, today):
    """True the first time it is asked on `today`, and notes the day before the request is sent: a failed read is not tried again that day."""
    db.execute('CREATE TABLE IF NOT EXISTS scout_workable (day TEXT PRIMARY KEY)')
    with db:
        return db.execute('INSERT OR IGNORE INTO scout_workable (day) VALUES (?)', (today,)).rowcount == 1


def run(db, feeds, deadline, trial=False, today=None, opened=urllib.request.urlopen, out=print):
    """Reads the feed at most once a day and logs what it holds of `feeds` (published and failed entries of this run). A `trial` run never asks:
    there is one request a day. Never raises."""
    if trial:
        return None
    try:
        ours = {name_key(f.get('company')) for f in feeds if f.get('ats') == 'workable'} - {''}
        left = deadline - time.monotonic()
        if not ours or left < NEED_S:
            return out(f'Scout: Workable feed not read: {len(ours)} employers of ours, {left:.0f} s left in the job')
        if not _due(db, today or date.today().isoformat()):
            return None
        before, began = _memory_mb(), time.monotonic()
        request = urllib.request.Request(URL, headers={'User-Agent': USER_AGENT, 'Accept-Encoding': 'gzip'})
        with opened(request, timeout=60) as response:
            found = count(response, ours, deadline)
        memory = f', memory {before} MB before, {found["peak"]} MB at most' if before else ''
        out(f'Scout: Workable feed: {found["jobs"]} jobs from {found["employers"]} employer names; {found["found"]} of our {len(ours)} Workable employers '
            f'are named in it, with {found["found_jobs"]} jobs; {found["packed"] / 1e6:.0f} MB packed, {found["plain"] / 1e6:.0f} MB unpacked, '
            f'{time.monotonic() - began:.0f} s{memory}')
    except Exception as error:  # noqa: BLE001 — a count never ends the run that already published
        out(f'Scout: Workable feed not read: {type(error).__name__}: {error}'[:300])
    return None
