"""The scheduled search's extra two minutes: the employer sites its three minutes did not reach are downloaded, so every site is read over a day or so.
Owner, 14 Dec 2026, asked whether scheduled runs may keep reading sites in the background about 2 more minutes with no extra AI: "Yes, scheduled +2 min". A search
the person starts stays at 3 minutes. The app starts it after a scheduled search ended (desktop/lib/read-ahead.js) and stops it when any other search starts.
It only downloads: no AI call, no job listed, nothing written to Notion. Each answer waits in src/sources/late_reads.py and the next search takes it in place of a
request, then sorts and places its jobs as any other site's. Company careers pages and pages read in the person's browser are left to the search (the first are read with AI).
It needs no run lock: it writes only its own answers and the sites' turns. Run: python -m src.sources.read_ahead --budget 120. Tests: tests/unit/sources/test_read_ahead.py."""
import argparse
import contextlib
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait

from .. import run_exit, time_budget
from ..paths import DATA
from ..press import budget
from ..ai import slots
from . import ats, careers, feed_facts, feeds, late_reads, read_budget, site_turns

KEEP_HOURS = budget.value('read_ahead.KEEP_HOURS')   # a daily schedule's next search still finds them
SEARCH_ONLY = ('careers', 'visit')   # feed kinds left to the search: read with AI, or in the person's own browser
MARK_EVERY = 20   # sites between two saves of the turns: a stopped run loses at most this many


def _slim(jobs):
    """The jobs as the next search needs them: the text only of a job that could be in the person's places (the others are only counted)."""
    return [job if feeds.could_be_in_places(job) else {**job, 'description': ''} for job in jobs]


def read_one(source, fact, fetcher):
    """Read one site -> what to keep for the next search: {'jobs', 'tag'}, {'same': True} when its list is unchanged, None when it failed."""
    with ats.conditional(feed_facts.ask(fact)) as state:
        jobs, failure = feeds._fetched(fetcher, source)
    if isinstance(failure, ats.Unchanged):
        return {'same': True}
    return None if failure is not None or jobs is None else {'jobs': _slim(jobs), 'tag': feed_facts.tag_of(state)}


def run(db, seconds, fetcher=None):
    """Read the sites the last search left, in their order, until `seconds` are used -> how many were read. A site open at the end is not waited for."""
    late_reads.prune()
    key = read_budget.key_of
    waiting = [source for source in read_budget.left() if source.get('ats', 'greenhouse') not in SEARCH_ONLY and not late_reads.has('employer', key(source))]
    facts, fetcher, end = feed_facts.load(db), fetcher or feeds.fetch, time_budget.now() + seconds
    db.commit()   # no lock on the job cache while the sites are read
    pool, pending, read, tried = ThreadPoolExecutor(max_workers=feeds.FETCH_WORKERS), {}, 0, []

    def save():
        site_turns.mark(db, tried, feed_facts._now().isoformat(timespec='seconds'))
        tried.clear()
    todo = iter(waiting)
    try:
        while True:
            while len(pending) < feeds.FETCH_WORKERS and time_budget.now() < end and (source := next(todo, None)) is not None:
                pending[pool.submit(slots.carry(read_one), source, facts.get(key(source)), fetcher)] = key(source)
            if not pending:
                break
            done, _ = wait(pending, timeout=max(0.0, end - time_budget.now()), return_when=FIRST_COMPLETED)
            if not done:
                break
            for future in done:
                board = pending.pop(future)
                tried.append(board)
                if (answer := future.result()) is not None:
                    late_reads.keep('employer', board, answer, hours=KEEP_HOURS)
                    read += 1
            if len(tried) >= MARK_EVERY:
                save()
    finally:
        tried.extend(pending.values())
        save()
        pool.shutdown(wait=False, cancel_futures=True)
    print(f'Employers: {read} more of {len(waiting)} waiting sites read ahead for the next search', flush=True)
    return read


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--budget', type=int, required=True, help='seconds')
    args = parser.parse_args(argv)
    careers.READER = careers.CHOOSER = None   # no AI in this process, whatever a site's reader tries
    run_exit.until(time_budget.now() + args.budget)
    with contextlib.closing(feeds.database(DATA / 'jobs.sqlite')) as db:
        run(db, args.budget)
    return 0


if __name__ == '__main__':
    raise SystemExit(run_exit.finish(main()))
