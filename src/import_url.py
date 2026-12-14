"""One job link, put through the same path as a job a search found.

The posting is read, stored, given stage-1 facts and a stage-2 fit score, then written to Job Matches as
Open. It is not an application: nothing is marked Applied and Gmail is not checked. A page that cannot be
read (a sign-in page instead of the posting, a refusal, or no posting text) is refused, saying what to do instead. The caller shows that.
An AI that does not answer never costs the job: it is listed without a score, and a later search scores it.
"""
from datetime import datetime, timezone

from . import features, store
from .ai import cost, enrich, score
from .notion import ledger
from .paths import local_profile


class Refused(ValueError):
    """A link that cannot be taken on: the words for a log, and `reason`, the app's own key for them (desktop/renderer/pages/add-result.js)."""

    def __init__(self, reason, text):
        super().__init__(text)
        self.reason = reason


SOURCE = 'Imported link'
NOTE = 'imported'  # the Jobs list keeps a job you asked for even when a crawl would have filtered it out
MIN_DESCRIPTION = 80


def _tracked(stores, url):
    """The answer for a link already among your applications, or None (row: its record; the run links to a new match only)."""
    existing = stores.applications.get(url)
    if not existing:
        return None
    title = existing['title'] or url
    return {'ok': True, 'line': f'Already in your applications ({existing["stage"] or "tracked"}): {title}', 'subject': title,
            'row': existing, 'created': False}


def _judged(db, item, facts, fit, profile, *, client, stats):
    """(facts, fit) of the job: the ones already stored, else read and scored now and saved. Raises what the AI raises."""
    if client is None and not (facts and fit):
        from .ai import engine
        client = engine.client(action='import')
    stats = {} if stats is None else stats
    if not facts:
        facts, usage = enrich.extract(client, enrich.DEFAULT_MODEL, item)
        enrich.save(db, item, enrich.DEFAULT_MODEL, facts)
        cost.add(stats.setdefault('enrich', {}), enrich.DEFAULT_MODEL, usage)
    item = dict(item, ai=facts)
    if not fit:
        fit, usage = score.score_one(client, score.DEFAULT_MODEL, item, profile)
        score.save(db, item, score.DEFAULT_MODEL, fit, profile)
        cost.add(stats.setdefault('score', {}), score.DEFAULT_MODEL, usage)
    return facts, fit


def _note_unscored(error, stats):
    """Why the job has no score, in the run's log and its warnings (technical words: the app shows its own)."""
    why = cost.stop_line(error) if cost.limit_reached(error) else f'{type(error).__name__}: {error}'
    print(f'Warning: the added job was not scored: {why}')
    if stats is not None:
        stats.setdefault('warnings', []).append('The added job was not scored: the AI did not answer')


def run(db, url, *, stores, read_profile=None, client=None, stats=None, now=None):
    """Returns {ok, line, subject, row, created}; row: the match it wrote, as a record (the run links to it). Raises ValueError when
    the link cannot be taken on. The active store's data on every store; read_profile: what reads the Profile for scoring, the
    search's own (store_access.profile_source: Notion's page text there), else this Mac's profile or the store's Profile text."""
    url = (url or '').strip()
    if not url.startswith(('http://', 'https://')):
        raise Refused('link', 'Paste the job link (it starts with https://).')
    existing = _tracked(stores, url)
    if existing:
        return existing
    if not (features.enabled('enrich') and features.enabled('score')):
        raise Refused('noAi', 'Scoring needs an AI key. Add it in Settings, then add this job again.')
    pasted = url
    meta = ledger.page_meta(pasted)
    from . import ledger_store
    meta['company'] = ledger_store.company_for(stores, pasted, meta)
    # The board's own link when it has one, so this is the same row a Jobs check would store.
    url = (meta.get('url') or pasted).strip()
    if url != pasted:
        existing = _tracked(stores, url)
        if existing:
            return existing
    description = (meta.get('description') or '').strip()
    if len(description) < MIN_DESCRIPTION:
        if ledger.walled(pasted):
            raise Refused('signIn', 'This site showed a sign-in page instead of the posting. Paste the job\'s text, or open the posting in Chrome '
                             'and use the Jobadabra extension\'s "Read the jobs on this page".')
        raise Refused('unreadable', 'This page could not be read: it has no posting text.')
    now = now or datetime.now(timezone.utc)
    item = {'url': url, 'title': meta.get('title') or 'Role', 'company': meta.get('company') or '',
            'location': meta.get('location') or '', 'description': description,
            'date_posted': meta.get('date_posted'), 'notes': NOTE}
    job_id, _status = store.upsert_job(db, item, SOURCE, source_url=url, source_kind='job board', now=now)
    db.commit()
    seen = db.execute('SELECT first_seen_at FROM jobs WHERE id=?', (job_id,)).fetchone()
    item = dict(item, id=job_id, first_seen_at=(seen['first_seen_at'] if seen else now.isoformat(timespec='seconds')))
    fits = score.load(db)
    facts = enrich.load(db).get(job_id)
    profile = None
    if job_id not in fits:
        profile = score.scoring_profile((read_profile or (lambda: local_profile() or stores.texts.plain('profile')))() or '')
        if not (profile or '').strip():
            raise Refused('noProfile', 'Add your profile first. The fit score is read against it.')
    db.executescript(enrich.ENRICHMENT_TABLE)
    db.executescript(score.SCORES_TABLE)
    title, company = item['title'], item.get('company') or ''
    subject = ' — '.join(part for part in (company, title) if part)
    try:
        item['ai'], fit = _judged(db, item, facts, fits.get(job_id), profile, client=client, stats=stats)
    except Exception as error:  # noqa: BLE001 - whatever the AI step raises (two engines failed two ways for one person), the job stays added
        # Why (14 Dec 2026, owner: "another error. fix it"): the AI's failure ended the run here, after the job was stored and before anything was said, so the app showed
        # the run's bookkeeping line as the error. The job is in the list already (notes 'imported'), unscored: say that; the next search's scoring takes it.
        _note_unscored(error, stats)
        return {'ok': True, 'line': f'Added · {title} — {company} · not scored yet: the AI did not answer', 'subject': subject, 'row': None, 'created': False,
                'state': 'unscored', 'title': title, 'url': url}
    item['fit'] = fit
    # Why (owner, 14 Nov 2026, asked via AskUserQuestion: "Drop \"tier C\""): the tier letter is jargon; the fit score says it
    line = f"Added · {title} — {company} · fit {fit['score']}/100"
    # The same Open match a search writes, by the search's own sync (Notion: every scoring column, its page cache in db).
    created = stores.matches.get(url) is None
    stores.matches.sync(db, [item], partial=True)
    found = stores.matches.get(url) or {}
    row = {'id': found.get('id'), 'title': title, 'url': url, 'company': company} if found.get('id') else None
    return {'ok': True, 'line': line, 'subject': subject,
            'row': row, 'created': created}
