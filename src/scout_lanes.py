"""The central scout's slow lanes: the feeds of a site that told us to slow down are read one at a time at its pace, for the rest of the run, instead of being dropped.

Why (1 Jan 2027, run 53088242381): one 429 made host_pace turn away every queued request of that site, so 4,640 feeds were never asked and about 2,800 left the
index. A lane never asks faster than the site's learned gap, and never more than once a second; it waits out Retry-After; it stops at the run's deadline, or once
GIVE_UP feeds in a row were refused. Tests: tests/unit/engine/test_scout_lanes.py."""
import contextlib
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout

from .paths import DATA
from .sources import host_pace

FLOOR = 1.0     # seconds between two requests of a lane
GIVE_UP = 3     # feeds in a row the site refused (each already asked again by host_pace.open): the site is left for the next run
# The largest gap a central run starts with. In a simulation on the real gate, a kept 120 s left a system's 3,000 feeds nearly unread for 6 runs (6-20 a run, 13
# runs for all); from 10 s they took 6 runs. A site that still wants more room says 429 again, and the gap doubles as before.
KEPT_MAX = 10.0


@contextlib.contextmanager
def remembered(central):
    """The central run keeps what it learned about each site's pace in data/cache, which its runner saves between runs (data/host_pace.json it does not)."""
    if not central or host_pace.FILE:
        yield
        return
    host_pace.FILE, host_pace.KEPT_MAX = DATA / 'cache' / 'host_pace.json', KEPT_MAX
    host_pace.reset()
    try:
        yield
    finally:
        host_pace.FILE = host_pace.KEPT_MAX = None
        host_pace.reset()


class Lanes:
    def __init__(self, deadline, paced=True):
        """`deadline`: a time.monotonic() moment or None (no lane then: a run with no end must not wait on a site without one). paced=False: never (an install's scout)."""
        self.deadline = deadline if paced else None
        self._lanes, self._refused, self._lock = {}, {}, threading.Lock()

    def later(self, error, read):
        """A future of `read()` in the lane of the site `error` (a host_pace.Busy) names; None when there is no lane for it."""
        if self.deadline is None or not isinstance(error, host_pace.Busy):
            return None
        site = host_pace.domain(error.url)
        with self._lock:
            lane = self._lanes.get(site)
            if lane is None:
                lane = self._lanes[site] = ThreadPoolExecutor(max_workers=1)
        return lane.submit(self._read, site, read)

    def _read(self, site, read):
        """read()'s result; None when the lane gave the site up, so the feed stands as it was: never asked."""
        left = self.deadline - time.monotonic()
        if left <= 0 or self._refused.get(site, 0) >= GIVE_UP:
            return None
        with host_pace.patient(host_pace.clock() + left, FLOOR):
            result = read()
        if result.get('unasked'):   # its turn would come after the deadline
            return None
        self._refused[site] = self._refused.get(site, 0) + 1 if result.get('busy') else 0
        return result

    def result(self, waiting, otherwise, stop):
        """The lane's answer for a feed, or `otherwise` when none came by `stop` (monotonic)."""
        with contextlib.suppress(FutureTimeout):
            return waiting.result(timeout=max(0.0, stop - time.monotonic())) or otherwise
        return otherwise

    def close(self):
        for lane in self._lanes.values():
            lane.shutdown(wait=False, cancel_futures=True)
