"""The queue for tools/near-tests.py: one run at a time on a computer (two while it has room, roomy()), first come, first served, a branch's follow-up push before a new
branch's first, and each waiting run says its place."""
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
SECOND = LOCK + '.2'   # the second place, taken only while the computer has room
# Two runs at once only while this share of the processor stood idle over the last 2 s, and with this much memory free. Not the load number: on 24 Dec 2026 it
# stood at 400 while the processor was 25% idle (coordinator 27). Checked 24 Dec 2026: two runs share no port (the OS picks), no browser
# profile (each a fresh temp folder) and no temp path (each run its own TMPDIR). Why (coordinator 27, 24 Dec 2026): 9 pushes waited in one line, the oldest 12.5 min.
ROOMY_IDLE, ROOMY_FREE_GB = 40, 6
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


def ticket_name(follow_up, ns=None, pid=None):
    """A ticket's file name: after a ticket of a run without this rule (digits), a branch's follow-up push (a) before a new branch's first (b), each in the order it came."""
    return f'{"a" if follow_up else "b"}{time.time_ns() if ns is None else ns:020d}-{os.getpid() if pid is None else pid}'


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


def free_gb():
    """Memory the computer can give at once, in GB (free + inactive pages on macOS, MemAvailable on Linux); 0 when it cannot be read."""
    try:
        with open('/proc/meminfo') as meminfo:
            return next(int(line.split()[1]) for line in meminfo if line.startswith('MemAvailable')) / 2**20
    except (OSError, StopIteration, ValueError):
        pass
    try:
        import subprocess
        out = subprocess.run(['vm_stat'], capture_output=True, text=True, timeout=5).stdout
        size = int(out.split('page size of ')[1].split()[0])
        pages = sum(int(line.split(':')[1].strip().rstrip('.')) for line in out.splitlines() if line.startswith(('Pages free', 'Pages inactive', 'Pages speculative')))
        return pages * size / 2**30
    except (OSError, IndexError, ValueError, subprocess.SubprocessError):
        return 0.0


def idle_share(seconds=2):
    """Percent of the processor idle over `seconds`, measured (macOS iostat, Linux /proc/stat); 0 when it cannot be measured (then no second run)."""
    import subprocess
    try:
        with open('/proc/stat') as stat:
            first = [int(n) for n in stat.readline().split()[1:]]
        time.sleep(seconds)
        with open('/proc/stat') as stat:
            second = [int(n) for n in stat.readline().split()[1:]]
        spent = [b - a for a, b in zip(first, second)]
        return 100 * (spent[3] + spent[4]) / max(sum(spent), 1)
    except (OSError, ValueError, IndexError):
        pass
    try:
        out = subprocess.run(['iostat', '-c', '2', '-w', str(seconds)], capture_output=True, text=True, timeout=seconds + 10).stdout.splitlines()
        heads = next(line.split() for line in out if ' id ' in f' {line} ')   # the column names; the last line is the 2 s just measured (the first is since boot)
        return float(out[-1].split()[len(out[-1].split()) - len(heads) + heads.index('id')])
    except (OSError, IndexError, ValueError, subprocess.SubprocessError):
        return 0.0


def roomy(idle=None, free=None):
    """Whether a second run may start beside one: the processor measured idle enough, and enough free memory."""
    return (idle_share() if idle is None else idle) >= ROOMY_IDLE and (free_gb() if free is None else free) >= ROOMY_FREE_GB


def started_at(ticket):
    """(when its run started, the place it holds: 0 or 1) from a running ticket's text; an old run's text is only the time."""
    words = ticket.read_text().split()
    if not words:
        raise ValueError('a waiting ticket: not started')
    return float(words[0]), int(words[1]) if len(words) > 1 else 0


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
        first = max(took - (now - started_at(line[0])[0]), 30)   # what is left of the running one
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


def left_behind(handles, ticket, fcntl):
    """Drop a ticket marked running while nothing holds its place: its run was killed and its pid now belongs to another process. True when it was dropped."""
    try:
        if not ticket.stat().st_size:
            return False
        handle = handles[started_at(ticket)[1]]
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


def one_at_a_time(say, temp=None, follow_up=False, max_wait=None):
    """Wait for this computer's turn. A run that dies keeps neither its place nor its ticket. `follow_up`: this branch pushed before (a fix of its PR): it waits
    before every new branch's first push, after the other follow-ups (coordinator 27, 24 Dec 2026). `max_wait`: seconds after which it gives up its place and returns None
    (the push then goes without local tests, MAX_WAIT)."""
    temp = Path(temp or tempfile.gettempdir())
    handles = [open(temp / LOCK, 'a'), open(temp / SECOND, 'a')]
    try:
        import fcntl
    except ImportError:   # Windows: no lock, nothing runs this beside another there
        handles[1].close()
        return Turn(handles[0])
    folder = temp / QUEUE
    folder.mkdir(exist_ok=True)
    ticket = folder / ticket_name(follow_up)
    said, last, since = '', 0.0, time.time()
    while True:
        ticket.touch()
        now = time.time()
        if max_wait is not None and now - since >= max_wait:
            ticket.unlink(missing_ok=True)
            for handle in handles:
                handle.close()
            return None
        line = tickets(folder, now)
        if any(left_behind(handles, other, fcntl) for other in line if other != ticket):
            continue
        running = [other for other in line if other.stat().st_size > 0]
        waiting = [other for other in line if other not in running]
        places = 2 if running and waiting[:1] == [ticket] and roomy() else 1   # measured only when one runs and this ticket is next in line
        if ticket in waiting and waiting.index(ticket) < places - len(running):
            for place in range(places):
                try:
                    fcntl.flock(handles[place], fcntl.LOCK_EX | fcntl.LOCK_NB)
                except OSError:
                    continue
                ticket.write_text(f'{now} {place}')   # not empty = running, since when, in which place
                handles[1 - place].close()
                return Turn(handles[place], ticket, temp)
            words = 'next, after the run that holds the lock'   # a run of a branch without this queue holds it
        else:
            words = place_words(line, ticket, temp, now) if ticket in line else said
        if words != said and (now - last >= SAY_AGAIN or words.split(',')[0] != said.split(',')[0]):
            say(f'waiting: {words}')
            said, last = words, now
        time.sleep(1)


# A push waits at most this long in the line; then it goes out without the local tests, says so, and CI tests it. The owner, 24 Dec 2026, asked via coordinator 27:
# "a push waits at most 5 minutes in that line. After that it goes out without the local tests, says so in its log, and GitHub tests it" → "Yes, at most 5 minutes (Recommended)".
MAX_WAIT = 5 * 60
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
