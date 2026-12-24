"""The queue for tools/near-tests.py: one run at a time on a computer, first come, first served, and each waiting run says its place."""
# Why (24 Dec 2026): every waiter polled one lock once a second, so the next holder was random: with five pushes waiting one waited 23 minutes while later ones went first.
import json
import os
import statistics
import tempfile
import time
from pathlib import Path

LOCK = 'jobadabra-near-tests.lock'
QUEUE = 'jobadabra-near-tests.queue'   # one ticket per run, named <arrival ns>-<pid>; it only decides the order, the lock below stays the one thing that keeps two runs apart
TOOK = 'jobadabra-near-runs.json'   # how long the last runs held the lock, for "about N min"
STALE = 60   # a waiting run touches its ticket every second; a ticket left untouched this long is not a waiting run (its pid may have been reused)
SAY_AGAIN = 60


def alive(pid):
    """Is the process with this id still running? One that cannot be asked about counts as running."""
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except OSError:
        return True
    return True


def tickets(folder, now):
    """The live tickets, oldest first; a dead or abandoned one is removed."""
    live = []
    for path in sorted(folder.glob('*-*')):
        try:
            running = path.stat().st_size > 0
            if alive(int(path.name.rsplit('-', 1)[1])) and (running or now - path.stat().st_mtime < STALE):
                live.append(path)
            else:
                path.unlink()
        except (OSError, ValueError):
            continue
    return live


def usual(temp):
    """Seconds a run usually holds the lock: the middle of the last ones, else 5 minutes."""
    try:
        return statistics.median(json.loads((temp / TOOK).read_text()))
    except (OSError, ValueError, TypeError, statistics.StatisticsError):
        return 300


def place_words(line, ticket, temp, now):
    """'place 3 of 5, about 12 min': place 1 is the run that holds the lock."""
    place = line.index(ticket) + 1
    took = usual(temp)
    try:
        first = max(took - (now - float(line[0].read_text())), 30)   # what is left of the running one
    except (OSError, ValueError):
        first = took
    minutes = max(round((first + took * max(place - 2, 0)) / 60), 1) if place > 1 else 1
    return f'place {place} of {len(line)}, about {minutes} min'


class Turn:
    """Held from one_at_a_time until close(): the lock, the ticket, and the time it started (for the next runs' estimate)."""

    def __init__(self, handle, ticket=None, temp=None):
        """`handle` holds the lock; `ticket` and `temp` are None where there is no queue (Windows)."""
        self.handle, self.ticket, self.temp, self.started = handle, ticket, temp, time.time()

    def close(self):
        """Record how long the turn took, drop the ticket and release the lock; a failed write is ignored."""
        if self.ticket:
            try:
                took = json.loads((self.temp / TOOK).read_text())
            except (OSError, ValueError):
                took = []
            try:
                (self.temp / TOOK).write_text(json.dumps([*took, round(time.time() - self.started)][-8:]))
                self.ticket.unlink()
            except (OSError, TypeError):
                pass
        self.handle.close()


def left_behind(handle, ticket, fcntl):
    """Drop a ticket marked running while nothing holds the lock: its run was killed and its pid now belongs to another process. True when it was dropped."""
    try:
        if not ticket.stat().st_size:
            return False
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return False
    try:
        ticket.unlink()
    except OSError:
        return False
    finally:
        fcntl.flock(handle, fcntl.LOCK_UN)
    return True


def one_at_a_time(say, temp=None):
    """Wait for this computer's turn. A run that dies keeps neither the lock nor its place."""
    temp = Path(temp or tempfile.gettempdir())
    handle = open(temp / LOCK, 'a')
    try:
        import fcntl
    except ImportError:   # Windows: no lock, nothing runs this beside another there
        return Turn(handle)
    folder = temp / QUEUE
    folder.mkdir(exist_ok=True)
    ticket = folder / f'{time.time_ns():020d}-{os.getpid()}'
    said, last = '', 0.0
    while True:
        ticket.touch()
        now = time.time()
        line = tickets(folder, now)
        if line and line[0] == ticket:
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                ticket.write_text(str(now))   # not empty = running, since when
                return Turn(handle, ticket, temp)
            except OSError:   # a run of a branch without this queue holds the lock
                words = 'next, after the run that holds the lock'
        elif line and left_behind(handle, line[0], fcntl):
            continue
        else:
            words = place_words(line, ticket, temp, now) if ticket in line else said
        if words != said and (now - last >= SAY_AGAIN or words.split(',')[0] != said.split(',')[0]):
            say(f'waiting: {words}')
            said, last = words, now
        time.sleep(1)


PY_SLOTS = 2   # python rule batches at once on this computer, outside the one-run lock (coordinator 27, 24 Dec 2026: "at most two ... or the queue only moves into the processor")


def python_slot(say, temp=None, slots=PY_SLOTS):
    """Wait for one of PY_SLOTS places for a python rule batch; -> an open file whose closing frees the place. These tests only read files, git and their own temp
    folders (checked 24 Dec 2026: no port, browser or shared temp path among the 46), so they need not wait in the one-run line (one_at_a_time)."""
    temp = Path(temp or tempfile.gettempdir())
    try:
        import fcntl
    except ImportError:   # Windows: nothing runs this beside another there
        return open(os.devnull, 'a')
    told = False
    while True:
        for n in range(slots):
            handle = open(temp / f'jobadabra-near-python-{n}.lock', 'a')
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                return handle
            except OSError:
                handle.close()
        if not told:
            say(f'waiting: {slots} python rule batches already run on this computer')
            told = True
        time.sleep(1)
