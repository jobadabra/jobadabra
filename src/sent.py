"""What counts as a sent application and which 7 days a weekly figure covers: the one rule the report, the funnel and the app share.

Why (owner, 24 Dec 2026): Weekly said "0 applications sent in the last 7 days" beside a Sent list with sends from this week; it was Monday's saved text, and it had counted 8 calendar days.
The app's copy of the rule is desktop/renderer/jobs-view.js isSent; both are fed tests/fixtures/sent-records.json.
"""
from datetime import date, timedelta

from .notion.ledger import OUTCOME_STAGES

DAYS = 7


def is_sent(stage, inbound, applied_on):
    """True for an application that was sent: at a sent stage, and for an opportunity that found you only once you applied (an Applied on date).
    An unconfirmed Submit has no sent stage, so it is not counted."""
    return stage in OUTCOME_STAGES and (not inbound or bool(applied_on))


def week(today):
    """(first, last) ISO days of the 7 calendar days ending `today` (a date): the days a weekly figure counts and names."""
    return (today - timedelta(days=DAYS - 1)).isoformat(), today.isoformat()


def covered(made, data):
    """(first, last) days a saved weekly report counted: what it stored, else (saved before 24 Dec 2026) the 8 days its code counted up to `made`."""
    found = (data or {}).get('period') or {}
    if found.get('from') and found.get('to'):
        return found['from'], found['to']
    last = date.fromisoformat(made[:10])
    return (last - timedelta(days=DAYS)).isoformat(), last.isoformat()
