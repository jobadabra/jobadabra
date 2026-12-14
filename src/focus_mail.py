"""Focus, part 4: what the mail check recorded on your jobs, for the one daily message (desktop/lib/daily-parts.js): the newest e-mail or invitation of each job, with its own id.

Why (owner, 14 Dec 2026: "the mail now is very disorganized"): the check's own card said one e-mail in several blocks, with no way to open, correct or dismiss it.
Pure: rows and events are store records. Guarded by tests/unit/ai/test_not_a_job.py.
"""
import re
from datetime import timedelta

from .focus_items import _field, _role, _when

DAYS = 14
FROM_MAIL = ('Gmail', 'Calendar')


def said(note, limit=140):
    """The check's one-line summary of an e-mail, without the subject and links it keeps beside it."""
    found = re.sub(r'\s*\(email: ".*"\)\s*$', '', note or '', flags=re.S)
    found = re.sub(r'\s+', ' ', re.sub(r'(Booking link:\s*)?https?://\S+', '', found)).strip()
    return found if len(found) <= limit else found[:limit - 1].rstrip(' ,·(') + '…'


def _kind(event):
    """What the e-mail meant for the job: the stage it moved it to, else the event's own kind (an interview for a new job is kept on the event that made the job)."""
    moved = (((event.get('changes') or {}).get('fields') or {}).get('Stage') or [None, None])[-1]
    return moved if moved in ('Confirmation received', 'Interview scheduled', 'Rejected', 'Offer') else event.get('kind') or ''


def updates(rows, events, now):
    """[{event_id, page_id, kind, at, interview_at, company, job, job_url, note}], newest first: one a job, what you dismissed left out. `at`: when the check wrote it, so "new since the last message" holds."""
    by_id, newest = {row['id'].replace('-', ''): row for row in rows}, {}
    for event in events:
        at, row = _when(event.get('created_at') or event.get('at') or ''), by_id.get((event.get('app_id') or '').replace('-', ''))
        if not row or not at or at < now - timedelta(days=DAYS) or event.get('source') not in FROM_MAIL or not event.get('source_id'):
            continue
        key = row['id']
        if key not in newest or (at, event.get('at') or '') >= newest[key][0]:
            newest[key] = ((at, event.get('at') or ''), event, row)
    return [{'event_id': event['id'], 'page_id': row['id'], 'kind': _kind(event), 'at': when[0].isoformat(), 'interview_at': event.get('interview_at') or '',
             'company': _field(row, 'company') or _field(row, 'via'), 'job': _role(row), 'job_url': _field(row, 'url'), 'note': said(event.get('note'))}
            for when, event, row in sorted(newest.values(), key=lambda each: each[0], reverse=True) if not (event.get('changes') or {}).get('hidden')]
