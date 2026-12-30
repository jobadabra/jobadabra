"""The posting facts of the best unread good fits, read from the press beside the scorer (src/daily_search.py); the daily insight's figures come from them.

Why beside, from the press (30 Dec 2026): scoring takes every second while jobs wait for a score (the scorer beside the search runs from the press to the
run's end), so a reading after it got none from October and the insight repeated old postings; seconds kept back for it were eaten by scoring calls already
running (10 Nov 2026, "0 of 74, Time is up"). Scoring still starts first, keeps all its time and its calls go first (owner, 7 and 10 Nov 2026). The good
fits are those scored by earlier searches: a job first scored in this one is read by the next. Tests: tests/unit/ai/test_good_fit_reading.py."""
import threading

from . import enrich, score, slots
from .insights_data import GOOD_FIT
from ..press import rank, stage


def unread(db, dismissed):
    """Ids of the open jobs that are a good fit, not dismissed, and have no posting facts yet, best score first; none when they cannot be listed."""
    ids = []
    with stage.guard('good fits to read') as caught:
        fits = score.load(db)
        fit = lambda job: (fits.get(job['id']) or {}).get('score') or 0
        waiting = [job for job in enrich.pending_jobs(db, 10**9) if fit(job) >= GOOD_FIT and job.get('url') not in dismissed]
        ids = [job['id'] for job in rank.jobs(waiting, rank.best_fit(fit))]
    if caught:
        print(f'Warning: good fits to read not listed ({caught.reason})')
    return ids


def read_beside(path, dismissed, limit, time_budget):
    """Lists and reads the `limit` best unread good fits (1-3 AI calls each) in a thread with its own connection to the jobs file at `path` (a SQLite
    connection belongs to the thread that opened it). Its calls queue at LATER, behind every score. -> the call that waits for it, to the run's end at
    most, and returns (the reading's counts, or None while it still runs; its warnings; the ids it took, or None while it has not listed them)."""
    stats, warnings, took = {}, [], {'ids': None}

    def work():
        from .. import store
        with stage.guard('good fits') as caught:
            own = store.connect(path)
            try:
                own.execute('PRAGMA busy_timeout = 10000')   # the search and its scorer write the same file
                took['ids'] = set(unread(own, dismissed)[:limit])
                if took['ids']:
                    with slots.priority(slots.LATER):
                        print(enrich.run(own, enrich.DEFAULT_MODEL, limit, stats=stats, only_ids=took['ids']))
            finally:
                own.close()
        if caught:   # AI trouble never blocks the search
            print(f'Warning: enrichment skipped: {caught.reason}: {caught.error}')
            warnings.append(f'enrichment skipped: {caught.reason}')
            took['ids'] = took['ids'] or set()
    thread = threading.Thread(target=work, name='good-fits', daemon=True)
    thread.start()

    def wait():
        end = time_budget.end()
        thread.join(None if end is None else max(0.0, end - time_budget.now()))
        return (None if thread.is_alive() else dict(stats)), warnings, took['ids']
    return wait
