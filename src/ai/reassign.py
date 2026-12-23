#!/usr/bin/env python3
"""Your answer about an email the Gmail check wasn't sure where to place.

- "Is this about …?" (Focus): an email event on no job (Needs you) goes to the job you pick, a new job, or nowhere.

    python -m src.ai.reassign move <event id> <job URL | new | none | hide>
none = Not a job, hide = Dismiss (src/ai/not_a_job.py); from a message's buttons the id may also be a job's.
Prints one JSON line: {"ok": true, "text": "..."}.
"""
import argparse
import json
import re
import sys

from ..app_source import APP_SOURCE
from ..stores import open_stores
from ..notion import origin
from . import mail, not_a_job, opportunity

NONE, NEW, HIDE = 'none', 'new', 'hide'


def _new_job(stores, event, changes):
    """A job from the email: what the AI read in it (company, role: kept on the event by ask()) and, for the rest, the sender and subject; Focus then asks
    for any details still missing. A confirmation is the person's own application (Stage Applied, Outbound), anything else a lead. Its store record, or None."""
    sender, subject = changes.get('from', ''), changes.get('subject', '') or event['kind']
    parsed = re.match(r'\s*"?([^"<]*)"?\s*<([^>]+)>', sender)
    name, address = parsed.groups() if parsed else ('', sender)
    linkedin = 'linkedin.com' in sender.lower()
    company, role = changes.get('company', ''), changes.get('role', '')
    applied = event['kind'] in origin.APPLIED_KINDS and bool(company or role)   # a confirmation often names the employer and no role
    org, person = mail._sender_org(sender), '' if linkedin else mail.person_name(name)
    title = role or (f'Application to {company}' if applied else opportunity.reply_title(company or org, person, 'LinkedIn' if linkedin else 'Email'))
    lead = {'title': title, 'role_unknown': not role, 'company': company,
            'recruiter_company': '' if applied else org, 'recruiter_name': '' if applied else person,
            'recruiter_email': '' if linkedin or applied else address.strip(),
            'platform': 'LinkedIn' if linkedin else 'Email', 'in_house': applied}
    url = opportunity.lead_url(lead, '', event['source_id'])
    record, _ = opportunity.track(stores, lead, f"Subject: {subject}\n\n{event['note']}", source='Gmail',
                                  event_source=APP_SOURCE, gmail_id=event['source_id'], at=event['at'] or None, url=url, applied=applied,
                                  note=f'From an email you placed: "{subject[:120]}"')
    return record or stores.applications.get(url) or opportunity.same_pitch(stores, lead)   # already tracked: that job


def move(stores, event_id, target, now=None):
    """Put the email's event on the job you picked and let that job move on with it."""
    if target in (NONE, HIDE):
        return (not_a_job.correct if target == NONE else not_a_job.hide)(stores, event_id)
    event = stores.events.get(event_id)
    if event is None:
        return {'ok': False, 'text': 'That email is no longer waiting for an answer.'}
    changes = event.get('changes') or {}
    record = _new_job(stores, event, changes) if target == NEW else stores.applications.get(target)
    if record is None:
        return {'ok': False, 'text': 'That job is no longer in your list. Pick it again, or choose a new job.'}
    if changes.get('company') and mail._nameless(record):   # Why (5 Nov 2026, #3316 review): the person placed it here, so the next email names this job and needs no question
        stores.applications.update(record['id'], {'company': changes['company'][:200]})
        record['company'] = changes['company'][:200]
    interview_at = event.get('interview_at') or changes.get('interview_at')
    fields = mail.advance(stores, record, event['kind'], interview_at, now, at=event['at'])
    stores.events.update(event_id, {'app_id': record['id'], 'needs_you': False, 'changes': mail.changes_of(
        fields, {'from': changes.get('from', ''), 'subject': changes.get('subject', '')})})
    moved = ' → '.join(f"{name}: {after}" for name, (_, after) in fields.items() if name in ('Stage', 'Next interview'))
    return {'ok': True, 'text': f"Now on {mail._label(record)}" + (f" ({moved})" if moved else '') + '.'}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest='command', required=True)
    moving = sub.add_parser('move')
    moving.add_argument('event_id')
    moving.add_argument('target', help='a job URL, "new", "none" or "hide"')
    args = parser.parse_args(argv)
    try:
        result = move(open_stores(), args.event_id, args.target)
    except Exception as error:  # noqa: BLE001 — the app shows the reason
        result = {'ok': False, 'text': f'{type(error).__name__}: {error}'[:300]}
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result.get('ok') else 1


if __name__ == '__main__':
    sys.exit(main())
