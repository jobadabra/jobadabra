"""A job board hands over completed postings and pages within each round: a round is one search word in one place (found_boards._read).

Design (13 Nov 2026, owner, asked via AskUserQuestion by sa: "Yes, hand over per round (Recommended)"): a round's jobs belong to the search the
moment the round ends. One owner: the thread that keeps the boards (found_boards.read's loop) hands them, each job once; the board's own verdict
(relevant or not, another way, read next time) is still decided once, when the board ends, and then hands only what no round gave.
Why (run 43416392766, a data analyst in Nuremberg): a board gave its jobs only when ALL its rounds had ended. Four boards read 40 new local jobs
in rounds that ended between second 35 and 125, were still in a later round at the search's end, and the search listed none of them.
Invariants: a board's thread only queues (ended); nothing is judged or kept in it. A job is handed once per board read (rest). The listener
travels on the board's own fetch function, passed down: no state of the module's own.
Tests: tests/unit/sources/test_board_rounds.py.
"""
import queue
from concurrent.futures import wait


def linked(pages, on_declared):
    """Hand completed structured postings in link order within each batch. The reader keeps the full results.
    Why (#4255, pair 50605657827): one placement and title pass per link gave Sofia 96 single-job
    groups. Collect until the next reader tick or the last link, whichever comes first."""
    from . import read_budget
    cut = read_budget.cut_at()
    pending = pages
    while pending:
        left = read_budget.seconds_left(cut)
        tick = read_budget.BETWEEN_S if left is None else min(left, read_budget.BETWEEN_S)
        done, _ = wait(pending, timeout=tick)
        jobs = [job for page in pending if page in done for job in page.result()[0]]
        if jobs:
            on_declared(jobs)
        pending = [page for page in pending if page not in done]
        if pending and left is not None and left <= tick:
            print(f'Job boards: {len(pending)} linked pages unfinished at the read cut', flush=True)
            break
    return [page.result() for page in pages if page not in pending]


def _fresh(seen, jobs):
    """Count each URL once within the caller's scope (a round stream or the whole read including replacements)."""
    new = []
    for job in jobs:
        if job.get('url') not in seen:
            seen.add(job.get('url'))
            new.append(job)
    return new


class Progress:
    """Publish each URL once per board read, whether a link, a page or the round finishes first."""

    def __init__(self, board, fetch):
        self.board, self.fetch, self.seen = board, fetch, set()

    def hand(self, jobs):
        """Keep repeated pages in the final result, but never send a posting to the listener twice."""
        if getattr(self.fetch, 'on_round', None) is not None:
            ended(self.fetch, _fresh(self.seen, jobs))

    def page(self, jobs):
        """Raw postings use the same board identity and place as the final list."""
        from .board_ai_read import _shaped
        self.hand(_shaped(self.board, jobs))

    def links(self, fetch):
        """Only listing reads report linked postings. Leave shared and rendered fetchers untouched."""
        if getattr(self.fetch, 'on_round', None) is None:
            return fetch

        def through(*args, **kwargs):
            return fetch(*args, **kwargs)
        through.on_declared = self.page
        return through


def ended(fetch, jobs):
    """Tell the listener on this fetch about jobs ready from a first page or a finished round."""
    listener = getattr(fetch, 'on_round', None)
    if listener is not None and jobs:
        listener(list(jobs))


class Rounds:
    """One read of several boards: the rounds their threads ended, handed by `hand(read_item, jobs)` in the keeping thread."""

    def __init__(self, hand):
        self.hand, self.queued, self.given = hand, queue.SimpleQueue(), {}

    def listen(self, fetch, read_item):
        """`fetch`, the one function this board's read fetches through, now also carries where its rounds go (ended)."""
        fetch.on_round = lambda jobs: self.queued.put((read_item, jobs))
        return fetch

    def take(self):
        """In the keeping thread: hand the rounds ended so far."""
        while True:
            try:
                read_item, jobs = self.queued.get_nowait()
            except queue.Empty:
                return
            new = self.rest(read_item, jobs)
            if new:
                self.hand(read_item, new)

    def rest(self, read_item, jobs):
        """The jobs of this board read no round handed yet, each once; they count as handed from here on."""
        return _fresh(self.given.setdefault(id(read_item), set()), jobs)
