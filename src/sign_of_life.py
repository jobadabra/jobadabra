"""A long run says it is alive: one line after an answered request, at most every EVERY seconds, so the app's silence watchdog (desktop/lib/pipeline-run.js) tells slow from stuck.

Why (2 Jan 2027, the owner's first real move): reading what is on 5,286 pages took about 34 minutes with nothing printed, and the watchdog stopped it at 15.
An answered request is the sign: a run that hangs, or that asks and gets no answer, says nothing and is still stopped. Off until a run turns it on (`said`).
"""
import contextlib
import os
import time

EVERY_S = 10
_last = None   # None: off


def answered():
    """A request this run made got its answer."""
    global _last
    if _last is not None and time.monotonic() - _last >= float(os.environ.get('JOBADABRA_SIGN_OF_LIFE_S') or EVERY_S):   # the variable: a test's small limits
        _last = time.monotonic()
        print('working\n', end='', flush=True)   # one write: answers arrive on several threads (move_flight.py)


@contextlib.contextmanager
def said():
    """While inside, `answered` prints."""
    global _last
    was, _last = _last, time.monotonic()
    try:
        yield
    finally:
        _last = was
