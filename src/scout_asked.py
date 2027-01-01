"""Whether the central scout sent any request for a feed: watched at the pace gate, so a feed it never asked about is not counted as tried.

Why (31 Dec 2026): after one "slow down", src/sources/host_pace.py turns down every further request to that site without sending it. The scout filed those feeds
as tried and failed, so they went to the back of the queue and aged out of the index like broken ones.
It also counts, per job system, the requests sent, the good answers and the first slow-down: the run's log said only "busy", so nobody could tell what a site had
answered. Per system, never per domain: the lab's log is public and a careers page's domain names its employer. Tests: tests/unit/engine/test_scout_unasked_feeds.py."""
import contextlib
import threading

from .ai import slots
from .sources import host_pace

_thread = threading.local()   # the job system of this worker's current feed, and whether it got a turn
_lock = threading.Lock()
_systems = {}   # job system -> [requests sent, good answers, (status, Retry-After) of the first slow-down or None]


def _row():
    system = getattr(_thread, 'system', None)
    return _systems.setdefault(system, [0, 0, None]) if system else None


@contextlib.contextmanager
def watching():
    """While the block runs, remember for each worker whether the gate let a request through and count what was answered; the gate's own functions are back on exit."""
    gate, told, carry = host_pace.turn, host_pace.answer, slots.carry
    _systems.clear()

    def turn(url):
        gate(url)   # raises Busy when nothing will be sent
        _thread.sent = True
        with _lock:
            row = _row()
            if row:
                row[0] += 1

    def answer(url, status, wait=None, *args, **kwargs):
        slow = told(url, status, wait, *args, **kwargs)
        with _lock:
            row = _row()
            if row and slow:
                row[2] = row[2] or (status, wait)
            elif row and status < 400:
                row[1] += 1
        return slow

    def carried(fn, *args, **kwargs):
        """slots.carry, taking the job system along: the Umantis and careers-page readers open their job pages in threads of their own."""
        system, run = getattr(_thread, 'system', None), carry(fn, *args, **kwargs)

        def inside(*a, **k):
            before = getattr(_thread, 'system', None)
            _thread.system = system
            try:
                return run(*a, **k)
            finally:
                _thread.system = before
        return inside

    host_pace.turn, host_pace.answer, slots.carry = turn, answer, carried
    try:
        yield
    finally:
        host_pace.turn, host_pace.answer, slots.carry = gate, told, carry


def start(system):
    """Forget the last feed: this worker begins another, of job system `system`."""
    _thread.system, _thread.sent = system, False


def never(error):
    """True when this feed failed because its site asked us to slow down and no request for it was sent."""
    return isinstance(error, host_pace.Busy) and not getattr(_thread, 'sent', False)


def report(failed):
    """Print what each job system was sent and answered, and the line telling the slow-downs apart."""
    with _lock:
        rows = sorted(_systems.items(), key=lambda row: -row[1][0])
    if rows:
        print('Scout requests by job system (sent, answered well; the first slow-down\'s status and Retry-After seconds): ' + ', '.join(
            f'{system} {sent}, {good}' + (f' (slow: {first[0]}, {"none" if first[1] is None else round(first[1])})' if first else '')
            for system, (sent, good, first) in rows))
    unasked = sum(1 for f in failed if f.get('unasked'))
    asked = sum(1 for f in failed if f.get('busy')) - unasked
    if asked or unasked:
        print(f'Scout: of the slow-downs, {asked} asked and refused, {unasked} never asked (not counted as tried)')
