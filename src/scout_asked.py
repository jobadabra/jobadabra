"""Whether the central scout sent any request for a feed: watched at the pace gate, so a feed it never asked about is not counted as tried.

Why (31 Dec 2026): after one "slow down", src/sources/host_pace.py turns down every further request to that site without sending it. The scout filed those feeds
as tried and failed, so they went to the back of the queue and aged out of the index like broken ones. Tests: tests/unit/engine/test_scout_unasked_feeds.py."""
import contextlib
import threading

from .sources import host_pace

_thread = threading.local()   # whether this worker's current feed got a turn


@contextlib.contextmanager
def watching():
    """While the block runs, remember for each worker whether the gate let a request through; the gate's own function is back on exit."""
    gate = host_pace.turn

    def turn(url):
        gate(url)   # raises Busy when nothing will be sent
        _thread.sent = True

    host_pace.turn = turn
    try:
        yield
    finally:
        host_pace.turn = gate


def start():
    """Forget the last feed: this worker begins another."""
    _thread.sent = False


def never(error):
    """True when this feed failed because its site asked us to slow down and no request for it was sent."""
    return isinstance(error, host_pace.Busy) and not getattr(_thread, 'sent', False)


def report(failed):
    """Print the log line telling the slow-downs apart; nothing with none."""
    unasked = sum(1 for f in failed if f.get('unasked'))
    asked = sum(1 for f in failed if f.get('busy')) - unasked
    if asked or unasked:
        print(f'Scout: of the slow-downs, {asked} asked and refused, {unasked} never asked (not counted as tried)')
