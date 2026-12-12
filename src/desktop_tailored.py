"""`src.desktop score-tailored --url <job>`: after Tailor CV, the job's score with what the tailored CV now shows (src/ai/score_tailored.py), kept in this Mac's
scores and on the job's match in the person's store, so the ring and the Match tab show the gain at once (owner, 12 Dec 2026).
`--anew`: the person just added something to their Experience, so the fit itself is judged again first (the score of `Re-score`, for this one job). Tests: tests/unit/ai/test_score_tailored.py."""
import json

from .ai import score, score_evidence, score_tailored


def _kept(db, stores, url):
    """(this Mac's score row of the job or None, its data, the store's match or None); the data comes from the store when another computer scored the job."""
    from .stores.base import url_key
    match, row = stores.matches.get(url), None
    db.executescript(score.SCORES_TABLE)
    for found in db.execute('SELECT jobs.url, scores.job_id, scores.data_json FROM scores JOIN jobs ON jobs.id=scores.job_id'):
        if url_key(found[0]) == url_key(url):
            row = {'id': found[1], 'data': json.loads(found[2])}
            break
    if row and row['data'].get('requirements'):
        return row, row['data'], match
    evidence = ((match or {}).get('fit_detail') or {}).get('evidence')
    return row, ({**evidence, 'score': int(match['fit'])} if evidence and match.get('fit') is not None else None), match


def score_tailored_job(db, stores, url, client=None):
    """{scored, fit, evidence}: scored is False when there is nothing to look at (no tailored CV here, or a score made before the requirements list: Re-score makes one)."""
    cv = score_evidence.tailored_cv(url)
    row, data, match = _kept(db, stores, url)
    if not cv or not data:
        return {'scored': False}
    if client is None:
        from .ai import engine
        client = engine.client(action='score')
    data, _ = score_tailored.apply(client, score.DEFAULT_MODEL, data, cv)
    if row and row['data'].get('requirements'):
        db.execute('UPDATE scores SET data_json=? WHERE job_id=?', (json.dumps(data, ensure_ascii=False), row['id']))
        db.commit()
    if match:
        stores.matches.upsert({'url': match['url'], 'fit': data['score'], 'fit_detail': {**(match.get('fit_detail') or {}), 'evidence': score_evidence.shown(data)}})
    return {'scored': True, 'fit': data['score'], 'evidence': score_evidence.shown(data)}


def score_anew(db, stores, url, profile, client=None):
    """As score_tailored_job, after a full new score of this one job; None when it cannot be made here (a job this Mac does not hold, no Profile, the AI refused).
    The scorer reads the tailored CV itself (src/ai/score.py score_one), so `before` is what the main CV is worth with the new Experience."""
    from . import digest
    from .stores.base import url_key
    from .stores.matches_sync import record
    job = next((found for found in digest.eligible_jobs(db)[0] if url_key(found['url']) == url_key(url)), None)
    if not job or not profile:
        return None
    db.executescript(score.SCORES_TABLE)
    db.execute("UPDATE scores SET input_hash='' WHERE job_id=?", (job['id'],))   # asked for: no shortcut (score.pending_jobs)
    db.commit()
    stats = {}
    print(score.run(db, [job], profile, score.DEFAULT_MODEL, 1, client=client, stats=stats, first_pass='', only_ids={job['id']}))
    if not stats.get('done'):
        return None
    fit = score.load(db)[job['id']]
    match = stores.matches.get(url)
    if match:
        made = record({**job, 'fit': fit}, match.get('status') or '')
        stores.matches.upsert({'url': match['url'], **{field: made[field] for field in ('fit', 'reason', 'fit_detail', 'tier', 'confidence', 'scored', 'scoring_method', 'places')}})
    return {'scored': True, 'fit': fit['score'], 'evidence': score_evidence.shown(fit)}


def command(db, args):
    """The desktop command (src/desktop.py)."""
    from .desktop_strategy import profile_for_scores
    from .desktop_tracker import _tracker
    from .store_access import run_stores
    tracker = _tracker()
    stores = run_stores(tracker)[0]
    done = score_anew(db, stores, args.url, profile_for_scores(tracker, stores)) if args.anew else None
    return done or score_tailored_job(db, stores, args.url), True
