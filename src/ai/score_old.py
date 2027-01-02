# Which scored jobs have an old score, read without an AI call or a write: the Re-score action's list (Find jobs never re-scores them).
"""Design (3 Nov 2026, owner, via the coordinator): "if those jobs are already in the jobs list that the users sees, and we just need to rescore, then
that should not be handled by find jobs at all". A job that already has a score is re-scored only by the Re-score action (mode rescore), so the
screens need the list of those jobs: this one function, read by Strategy's notice and by the Jobs list, so both count the same jobs.

A score is old when its posting text changed, the scoring part of the Profile was edited, or the person asked for it again (input_hash ''); NOT when
only the facts read from the posting arrived after the score (the reading step runs after scoring: counting it would mark every job old after
every search). Guarded by tests/test_score_old.py."""
from contextlib import contextmanager

from . import score
from ..stores.notion_blocks import as_in_notion


def old_ids(db, candidates, profile):
    """Ids of the candidates that have a score made from a different posting text or Profile than today's. -> set. profile: the whole Profile text.
    A candidate without a description, or without a score yet, is never in it (a job without a score is Find jobs' to score)."""
    if not profile:
        return set()
    # Why (2 Jan 2027): the move from Notion keeps the Profile's words and changes its spacing and escapes, so every score made before it counted as old and Re-score would have spent AI credit for nothing.
    scoring, in_notion = score.scoring_profile(profile), score.scoring_profile(as_in_notion(profile))
    rows = {row['job_id']: row for row in db.execute('SELECT job_id, scorer_version, input_hash FROM scores')}
    old = set()
    for job in candidates:
        row = rows.get(job['id'])
        if not row or not job.get('description'):
            continue
        current = {score.input_hash(job, facts, text) for facts in (job.get('ai'), None) for text in (scoring, profile, in_notion)}   # profile: scores made before scoring_profile existed
        if row['scorer_version'] != score.SCORER_VERSION or row['input_hash'] not in current:
            old.add(job['id'])
    return old


def rescorable(db, hidden=frozenset()):
    """The jobs a re-score can take: the scoring candidates (daily_helpers.to_score: listed, not hidden by an application, place known) that have a posting
    text to read. The ONE set every "needs re-scoring" number is cut to, so the dialog's count, the jobs the button queues, the jobs the run scores and the rows
    marked "Old score" can never differ (13 Nov 2026, owner: "I get "Re-score 10" while the number was 2": 10 expired jobs kept a previous-method score that no
    list shows and no run can take). -> list of jobs."""
    from ..daily_helpers import to_score
    return [job for job in to_score(db, hidden) if job.get('description')]


def rescore_queue(db, candidates, profile):
    """The jobs the Re-score run scores, best places first: the old scores among the candidates (old_ids) in the order the score queue gives. -> list of jobs."""
    old = old_ids(db, candidates, profile)
    return [job for job in score.queue(db, candidates, profile, scope='old') if job['id'] in old]


def one_job(db, candidates, wanted):
    """The one job a person asked to re-score (its code or its link), as a list: [] when it is not a candidate any more, has no posting text or has no score yet."""
    from ..notion.client import job_code
    scored = {row['job_id'] for row in db.execute('SELECT job_id FROM scores')}
    return [job for job in candidates if job['id'] in scored and job.get('description') and wanted in (job_code(job['url']), job['url'].strip())][:1]


@contextmanager
def asked_again(db, jobs):
    """While it is open, these jobs' scores count as asked for again (input_hash ''), so the scorer takes them even when their score is current. A job the AI gave
    no new score gets its mark back: a failed try never turns a current score into an old one."""
    before = {job['id']: row['input_hash'] for job in jobs for row in db.execute('SELECT input_hash FROM scores WHERE job_id=?', (job['id'],))}
    db.executemany("UPDATE scores SET input_hash='' WHERE job_id=?", [(job_id,) for job_id in before])
    db.commit()
    try:
        yield
    finally:
        db.executemany("UPDATE scores SET input_hash=? WHERE job_id=? AND input_hash=''", [(mark, job_id) for job_id, mark in before.items()])
        db.commit()
