"""`src.desktop score-tailored --url <job>`: after Tailor CV, the job's score with what the tailored CV now shows (src/ai/score_tailored.py), kept in this Mac's
scores and on the job's match in the person's store, so the ring and the Match tab show the gain at once (owner, 12 Dec 2026). Tests: tests/unit/ai/test_score_tailored.py."""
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


def command(db, args):
    """The desktop command (src/desktop.py)."""
    from .desktop_tracker import _tracker
    from .store_access import run_stores
    return score_tailored_job(db, run_stores(_tracker())[0], args.url), True
