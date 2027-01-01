"""The central scout's slow lanes: after a site told us to slow down, its other feeds are read one at a time instead of all being turned away at once.

Why (1 Jan 2027, run 53125421166): one 429 widens a site's gap, our own queue of 24 workers then passes the 10 s a request may wait, and every queued feed of that
site was turned away unasked (4,691 in that run). The 429 rule is unchanged (CLAUDE.md, src/sources/host_pace.py): a request is tried at most 3 more times, no wait on
the site is over 10 s, and a site that needs longer, or used its tries, is left for this run. Only our own queue may be waited in. Tests: tests/unit/engine/test_scout_lanes.py."""
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout

from .sources import host_pace

FLOOR = 1.0     # seconds between two requests of a lane


class Lanes:
    def __init__(self, deadline, paced=True):
        """`deadline`: a time.monotonic() moment or None (no lane then: a run with no end has no queue to finish). paced=False: never (an install's scout)."""
        self.deadline = deadline if paced else None
        self._lanes, self._left, self._lock = {}, set(), threading.Lock()
        self._read_count, self._not_site, self._not_time = Counter(), Counter(), Counter()   # per site: read, turned away by the site, by the run's end

    def reading(self, check):
        """check(item) for the pool, with a slowed site's feed queued in its lane ('waiting' in the result); check's 'slow' is the error it met."""
        def again(item):
            result = check(item)
            result.pop('slow', None)
            return result

        def first(item):
            result = check(item)
            waiting = self._later(result.pop('slow', None), lambda: again(item))
            return {**result, 'waiting': waiting} if waiting else result
        return first

    def collect(self, results, stop):
        """The results with each lane's answer in place; a feed whose lane gave no answer by `stop` (monotonic) stands as it was."""
        out = [self._result(r.pop('waiting'), r, stop) if 'waiting' in r else r for r in results]
        sites = sorted(set(self._lanes) | self._left)
        if sites:
            print('Scout: slowed sites read one feed at a time (read; not read because of the site, because of run time): ' + ', '.join(
                f'{site} {self._read_count[site]}; {self._not_site[site]}, {self._not_time[site]}{" (site left for this run)" if site in self._left else ""}'
                for site in sites))
        return out

    def _later(self, error, read):
        """A future of `read()` in the lane of the site `error` (a host_pace.Busy) names; None when there is no lane for it."""
        if self.deadline is None or not isinstance(error, host_pace.Busy):
            return None
        site = host_pace.domain(error.url)
        with self._lock:
            if error.__cause__ is not None:   # the site answered this request with a slow-down after every try: it is left for this run
                self._left.add(site)
            if site in self._left:
                self._not_site[site] += 1
                return None
            lane = self._lanes.get(site)
            if lane is None:
                lane = self._lanes[site] = ThreadPoolExecutor(max_workers=1)
        return lane.submit(self._read, site, read)

    def _read(self, site, read):
        """read()'s result; None when the site is left or the run is over, so the feed stands as it was: never asked."""
        left = self.deadline - time.monotonic()
        with self._lock:
            if left <= 0 or site in self._left:
                (self._not_site if site in self._left else self._not_time)[site] += 1
                return None
        with host_pace.patient(host_pace.clock() + left, FLOOR):
            result = read()
        with self._lock:   # the pool's threads write these too
            if result.get('busy'):   # the site's slow-down again, or it needs longer than we wait
                self._left.add(site)
                self._not_site[site] += 1
            elif result.get('unasked'):
                self._not_time[site] += 1
            else:
                self._read_count[site] += 1
        return None if result.get('unasked') else result

    def _result(self, waiting, otherwise, stop):
        try:
            return waiting.result(timeout=max(0.0, stop - time.monotonic())) or otherwise
        except FutureTimeout:
            return otherwise

    def close(self):
        for lane in self._lanes.values():
            lane.shutdown(wait=False, cancel_futures=True)
