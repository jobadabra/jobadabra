"""The posting facts of the best unread good fits, read beside a search's closing scoring pass (src/daily_search_scoring.py); the daily insight's figures come from them.

Why beside, not after (30 Dec 2026): scoring takes every second while jobs wait for a score, so the reading after it got none from October and the insight
repeated old postings; seconds kept back for it were eaten by scoring calls already running (10 Nov 2026, "0 of 74, Time is up"). Scoring still starts
first and keeps all its time (owner, 7 and 10 Nov 2026). Tests: tests/unit/ai/test_good_fit_reading.py."""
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


def read_beside(path, ids, limit, time_budget):
    """Reads `ids` (1-3 AI calls each) in a thread with its own connection to the jobs file at `path` (a SQLite connection belongs to the thread that
    opened it). Its calls queue at SCORE, so an engine with few slots takes them in turn with the scores. -> the call that waits for it, to the run's end
    at most, and returns (the reading's counts, or None while it still runs; its warnings)."""
    stats, warnings = {}, []

    def work():
        from .. import store
        with stage.guard('good fits') as caught:
            own = store.connect(path)
            try:
                with slots.priority(slots.SCORE):
                    print(enrich.run(own, enrich.DEFAULT_MODEL, limit, stats=stats, only_ids=set(ids)))
            finally:
                own.close()
        if caught:   # AI trouble never blocks the search
            print(f'Warning: enrichment skipped: {caught.reason}: {caught.error}')
            warnings.append(f'enrichment skipped: {caught.reason}')
    thread = threading.Thread(target=work, name='good-fits', daemon=True)
    thread.start()

    def wait():
        end = time_budget.end()
        thread.join(None if end is None else max(0.0, end - time_budget.now()))
        return (None if thread.is_alive() else dict(stats)), warnings
    return wait
