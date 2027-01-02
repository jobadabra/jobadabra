"""Several pages of the move's source asked for at once, each answer handed back in the order it was asked (src/stores/move.py).

Why (2 Jan 2027, the owner's first move): each page was asked for after the one before had answered, so 5,286 pages came at 1.8 a second where Notion allows
about 3. The shared pace (src/notion/pace.py) still holds every request to Notion's limit; only the waiting for answers overlaps.
Invariant: a worker only fetches. What was fetched is recorded by the one thread that asked, in the list's order. Guard: tests/unit/stores/test_store_move_flight.py.
"""
from collections import deque
from concurrent.futures import ThreadPoolExecutor

AHEAD = 2   # pages asked for and not yet handed back, for each worker: a long page at the front leaves the others work


def ordered(items, fetch, workers=1):
    """Yields (item, fetch(item)) in the order of `items`, which are taken on the caller's thread as places come free. With one worker, no thread is started.
    The first error in that order is raised; then, and when the caller stops early, what was not started never starts and what runs is waited for."""
    if workers <= 1:
        for item in items:
            yield item, fetch(item)
        return
    items, asked = iter(items), deque()
    with ThreadPoolExecutor(max_workers=workers) as pool:
        def ask():
            for item in items:
                asked.append((item, pool.submit(fetch, item)))
                return
        try:
            for _ in range(workers * AHEAD):
                ask()
            while asked:
                item, answer = asked.popleft()
                result = answer.result()
                ask()
                yield item, result
        finally:
            for _, answer in asked:
                answer.cancel()
