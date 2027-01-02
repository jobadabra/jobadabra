"""The desktop app's application status writes: set_status() through the store (src/stores: the job's Stage, any store), its undo for a dismissal, and
delete_job() with the Notion pages first (it moves to the store with Job Matches).

Guarded by tests/unit/stores/test_desktop.py and tests/unit/stores/test_import_url.py.
"""
import sys
from datetime import date

from . import store
from .day import iso_day
from .ai.kit import KIT_HEADING
from .desktop_jobs import has_kit, stage_status
from .stores import base, rules


NOTION_STAGES = {'saved': 'Saved', 'applied': 'Applied', 'dismissed': 'Dismissed'}


class InProcess(Exception):
    pass


def _failed(stores, error):
    where = 'Notion' if getattr(stores, 'name', '') == 'notion' else 'Your job tracker'
    return {'ok': False, 'error': f'{where} could not be updated ({type(error).__name__}); nothing changed. Try again.'}


def _mark(stores, job, status, on=None):
    """Write the status as the job's stage. Returns (outcome, stage now kept, or None when it is not known, the stage before).
    The store keeps a real application stage (Interview scheduled, Applied...) against Saved/Dismissed (a Telegram misfire
    must not close an application, src/stores/rules.py), so a Dismiss the person clicked here closes the job instead; Saved on
    one is refused: telling the person it worked while the stage stayed is what made a dismissed interview come back."""
    row, outcome, was = rules.mark_from(stores, job, NOTION_STAGES[status], on)
    current = (row or {}).get('stage') or None
    # Why (owner, 22 Dec 2026, A190): a recruiter's lead counts as saved (desktop_jobs.stage_status), so Dismiss answered ok and left it: nothing was applied to, it goes to Dismissed.
    if status == 'dismissed' and outcome == 'unchanged' and current == 'Recruiter lead':
        stores.applications.set_stage(job, 'Dismissed', base.local_today())
        return rules.UPDATED, 'Dismissed', was
    # Closed is where a Dismiss puts a job that was already being applied to; Save is its way back. One that was sent (applied_on) keeps its history.
    if status == 'saved' and outcome == 'unchanged' and current == 'Closed' and not row.get('applied_on'):
        stores.applications.set_stage(job, 'Saved', base.local_today())
        return rules.UPDATED, 'Saved', was
    if outcome != 'unchanged' or not current or current == NOTION_STAGES[status] or stage_status(current) != 'applied':
        return outcome, NOTION_STAGES[status] if outcome != 'unchanged' else current, was
    if status == 'dismissed':
        _, outcome = rules.mark(stores, job, 'Closed')
        return outcome, 'Closed', was
    raise InProcess(f'It is already in process ({current}), so it can not be saved. Dismiss it to close it.')


def _match(stores, url):
    """The job's Job Matches record (what a search found), or None."""
    key = base.url_key(url)
    return next((match for match in stores.matches.list() if base.url_key(match['url']) == key), None)


def _day(on):
    """The day the person says it was sent (YYYY-MM-DD), or why it can not be: not a day, or one not yet come."""
    try:
        day = date.fromisoformat(str(on))
    except ValueError:
        return None, 'That is not a date.'
    return (None, 'That day has not come yet.') if day.isoformat() > base.local_today() else (day.isoformat(), '')


def _freeze(stores, url, status, outcome, description=''):
    """A job newly Applied from the app (our Send, "I submitted it", the cloud) freezes its application record once, as the CLI's mark_applied
    does: what Application -> Submitted shows (A132, owner live on 0.9.89, 22 Dec 2026). Never blocks the mark; a failure is said on stderr."""
    if status != 'applied' or outcome in (None, 'unchanged'):
        return
    from . import ledger_store
    try:
        # No site visit while a Send waits: the posting text is the search's own copy (empty for a job only in the store).
        ledger_store.record(stores, url, posting=lambda _url: {'description': description})
    except Exception as error:  # noqa: BLE001 — Applied stands; the record can be redone (`record --force`)
        print(f'application record not frozen: {type(error).__name__}', file=sys.stderr)


def set_status(db, url, status, stores=None, on=None):
    """Record the status as the job's stage in the store (the truth; Saved/Dismissed never overwrite a real application
    stage, src/stores/rules.py), then in the local job cache. If the store can't be written, nothing changes.
    `on`: the day an Applied was sent, when the person says (Applying's "If yes, when?"); else the store stamps today."""
    if on:
        on, why = _day(on)
        if why:
            return {'ok': False, 'error': why}
    row = db.execute("""SELECT jobs.id, jobs.title, jobs.url, jobs.location, jobs.posted_at, jobs.first_seen_at,
                                 companies.name company FROM jobs JOIN companies ON companies.id=jobs.company_id
                          WHERE jobs.canonical_key IN (?, ?) OR jobs.url=?""", store.job_keys(url)).fetchone()
    if not row and stores and status in NOTION_STAGES:  # a job only in the store (no local copy): the store alone
        item = stores.applications.get(url) or _match(stores, url)  # a found job's ⭐ Save makes its Applications row
        if not item:
            return {'ok': False, 'error': 'job not found'}
        try:
            outcome, stage, was = _mark(stores, {'title': item['title'], 'company': item['company'], 'location': item['location'],
                                            'url': url}, status, on)
        except InProcess as error:
            return {'ok': False, 'error': str(error)}
        except Exception as error:  # noqa: BLE001
            return _failed(stores, error)
        _freeze(stores, url, status, outcome)
        return {'ok': True, 'notion': outcome, 'stage': stage, **_before(status, was)}
    if not row:
        return {'ok': False, 'error': 'job not found'}
    outcome = stage = was = None
    if stores and status in NOTION_STAGES:  # the store first: if it can't be written, nothing changes
        job = {'title': row['title'], 'company': row['company'], 'location': row['location'], 'url': row['url'],
               'posted': iso_day(row['posted_at']) or iso_day(row['first_seen_at'])}
        try:
            outcome, stage, was = _mark(stores, job, status, on)
        except InProcess as error:
            return {'ok': False, 'error': str(error)}
        except Exception as error:  # noqa: BLE001 — shown to the user; the local cache stays as it was
            return _failed(stores, error)
    if stores:
        kept = db.execute('SELECT description FROM jobs WHERE id=?', (row['id'],)).fetchone()
        _freeze(stores, row['url'], status, outcome, (kept['description'] if kept else '') or '')
    store.set_application_status(db, row['id'], 'dismissed' if stage == 'Closed' else status)
    db.commit()
    return {'ok': True, 'notion': outcome, 'stage': stage, **_before(status, was)} if outcome else {'ok': True}


def _before(status, was):
    """A dismissal says the stage it replaced, so its Undo can write it back (undo_dismiss); any other status says nothing."""
    return {'was': was} if status == 'dismissed' and was not in (None, 'Dismissed', 'Closed') else {}


def undo_dismiss(db, url, stage, stores):
    """Undo of a dismissal: the job's stage before it, in the store first, then in the local job cache. It starts nothing.
    Refused once the stage is no longer the dismissal's: a newer change is never overwritten."""
    try:
        outcome = rules.revert_dismissed(stores, url, stage)
    except Exception as error:  # noqa: BLE001 — shown to the user; nothing changed
        return _failed(stores, error)
    if outcome == base.UNCHANGED:
        return {'ok': False, 'error': 'The job is no longer dismissed, so there is nothing to undo.'}
    status = stage_status(stage)
    row = db.execute('SELECT id FROM jobs WHERE canonical_key IN (?, ?) OR url=?', store.job_keys(url)).fetchone()
    if row:
        store.set_application_status(db, row['id'], status)
    return {'ok': True, 'notion': outcome, 'stage': stage, 'status': status}


def unsave(db, url, stores):
    """A save taken back (the bookmark on the person's iPhone): only from Saved with nothing prepared yet, so a kit, its answers or an application
    is never undone by it. `kept`: the job stays as it is, and the phone says so. It starts nothing and deletes nothing."""
    try:
        item = stores.applications.get(url)
        if not item:
            return {'ok': False, 'kept': False, 'error': 'job not found'}
        if item['stage'] and (item['stage'] != 'Saved' or has_kit(item['stage'], item.get('next_step') or '') or stores.applications.section(item['id'], KIT_HEADING)):
            return {'ok': False, 'kept': True, 'error': 'Something is prepared for this job already, so it stays saved.'}
        if item['stage']:
            stores.applications.update(item['id'], {'stage': ''})
    except Exception as error:  # noqa: BLE001 — nothing changed; the press is tried again
        return _failed(stores, error)
    row = db.execute('SELECT id FROM jobs WHERE canonical_key IN (?, ?) OR url=?', store.job_keys(url)).fetchone()
    if row:
        store.set_application_status(db, row['id'], 'unreviewed')
        db.commit()
    return {'ok': True, 'stage': '', 'status': 'unreviewed'}


def _matches_rows(db, url):
    """The job's Job Matches page ids kept by the Notion sync ([] before its first sync: the table is the sync's own)."""
    if not db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='notion_matches'").fetchone():
        return []
    return db.execute("SELECT page_id FROM notion_matches WHERE url=?", (url,)).fetchall()


def delete_job(db, url, stores=None):
    """Delete a job you dismissed (owner, 7 Oct 2026: two Anthropic rows a Gmail check had made by itself): its Applications and Job Matches
    records leave the store (Notion: its trash, restorable there for 30 days), and the local copy becomes a marker so no search brings it
    back. Only a dismissed job: anything else is still a job you might act on."""
    row = db.execute("""SELECT jobs.id, COALESCE(applications.status, 'unreviewed') status FROM jobs
                        LEFT JOIN applications ON applications.job_id=jobs.id WHERE jobs.canonical_key IN (?, ?) OR jobs.url=?""", store.job_keys(url)).fetchone()
    found = stores.applications.get(url) if stores else None
    stage = (found or {}).get('stage') or ''
    if not row and not found:
        return {'ok': False, 'error': 'job not found'}
    if (row and row['status'] != 'dismissed' and not stage) or (stage and stage not in ('Dismissed', 'Closed')):
        return {'ok': False, 'error': 'Dismiss it first: only a dismissed job can be deleted.'}
    trashed = 0
    if stores:
        try:
            if found:
                stores.applications.delete(found['id'])
                trashed += 1
            if _match(stores, url):
                stores.matches.remove(url)
                trashed += 1
        except Exception as error:  # noqa: BLE001 — shown to the user; nothing local changes
            failed = _failed(stores, error)
            return {**failed, 'error': failed['error'].replace('nothing changed', 'nothing was deleted')}
    if row:
        store.delete_job(db, row['id'])
        if _matches_rows(db, url):
            db.execute("DELETE FROM notion_matches WHERE url=?", (url,))
        db.commit()
    return {'ok': True, 'trashed': trashed}
