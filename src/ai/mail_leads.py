"""Jobs an email introduces: the application a confirmation names, an interview lead, a recruiter lead.
Guarded by tests/test_mail_leads.py and tests/unit/notion/test_origin_column.py."""
from html import escape
import re
import sys

from .. import notification_cards as cards
from ..notion.ledger import REPLY
from ..stores import rules
from . import opportunity
from .mail_lines import _job_name, item, note_job
from .mail_match import PLATFORMS, _matches, _same_person, _sender_org, person_name
from .mail_read import _field, _role
from .mail_record import changes_of


TRACKABLE = ('Confirmation received', REPLY, 'Interview scheduled', 'Rejected', 'Offer')


def _from_email(stores, apps, result, email, stats, lines, on_new=None):
    """An Applications row for the role an email names (Stage Applied; the email's own event then moves it on).
    Keyed by company + role, so a second email about it (a duplicate, the rejection after the confirmation) finds it."""
    company, role = result['company'].strip(), result['role'].strip()
    words = lambda text: ' '.join(re.findall(r'[^\W_]+', text.lower()))   # any script: a company with no Latin letter must not read as no company
    same = [r for r in apps if words(company) and words(_field(r, 'company')) == words(company)
            and words(_role(r)) and (words(role) in words(_role(r)) or words(_role(r)) in words(role))]
    if same:
        # One job with exactly this title, else the only one whose title holds it. Several fit: ask, never the first (A189, 22 Dec 2026: the first was a job never sent).
        exact = [r for r in same if words(_role(r)) == words(role)]
        fits = exact if len(exact) == 1 else same
        return fits[0] if len(fits) == 1 else None
    # A recruiter's lead with the employer hidden (Company empty, Via = the agency): an email that names the employer may be
    # the same opportunity (2 Oct 2026: "AG Talent — Senior DevOps Engineer" and a twin "Blinq — DevOps Engineer").
    # Merged only when sure: the same person (the lead's contact email or name is in the email) and the same role.
    # Anything weaker (only the agency matches, another role, several leads) is asked about, never guessed
    # and never a new row: the caller asks in Focus and on the check's card.
    text = f"{email.get('from', '')} {email.get('subject', '')} {email.get('body', '')}"
    leads = [r for r in apps if not _field(r, 'company') and _matches(r, text)]
    sure = [r for r in leads if _same_person(r, text) and words(_role(r))
            and (words(role) in words(_role(r)) or words(_role(r)) in words(role))]
    if len(sure) == 1 and company:
        stores.applications.update(sure[0]['id'], {'company': company[:200]})
        sure[0]['company'] = company
        return sure[0]
    if leads:
        return None
    applied = (email['date'] or '')[:10]
    # The role may be on the list before it was applied to (Saved, Kit ready…) and applied to without marking it:
    # that row becomes the application, so the job keeps its posting, kit and fit instead of getting a twin.
    try:
        earlier = [r for r in stores.applications.list() if (r['company'] or '') == company
                   and words(_role(r)) and (words(role) in words(_role(r)) or words(_role(r)) in words(role))]
    except Exception:  # noqa: BLE001 — then a new row, as before
        earlier = []
    if len(earlier) > 1:
        earlier = [r for r in earlier if words(_role(r)) == words(role)]
        if len(earlier) != 1:
            return None   # several of your list fit: ask, never the first
    if earlier:
        row = earlier[0]
        changes = {'stage': 'Applied', 'date_approximate': True}
        if applied and not _field(row, 'applied_on'):
            changes['applied_on'] = applied
        stores.applications.update(row['id'], changes)
        row.update(changes)
        rules.add_event(stores, row, 'Applied', email.get('source', 'Gmail'), at=applied or None,
                        note=f'Applied without marking it; found in the email "{email["subject"][:120]}" (date is an upper bound)')
        apps.append(row)
        lines.append(item(row, 'Applied'))
        if stats is not None:
            stats.setdefault('updates', []).append(f"➕ Marked applied · {company} — {role[:70]}")
            note_job(stats, stats['updates'][-1], row)
        return row
    # No job found for it: asked, never created (owner, 7 Oct 2026: a photographer's Gmail check created two Anthropic SRE applications from the
    # inbox's own past, each a row with a Gmail link for its posting, no description, and fit 5). The caller asks "Which job?" in Focus; the
    # answer can be a job, a new job (src/ai/reassign.py, made then, with your OK) or none.
    return None


def _url(lead, text, email):
    """The new job's address: the posting the message links, else where the message is (an item read elsewhere than Gmail carries its own
    `link`: a LinkedIn conversation), else the Gmail message."""
    if email.get('link') and not str(lead.get('job_url') or '').startswith(('http://', 'https://')):
        return email['link']
    return opportunity.lead_url(lead, text, email['id'])


def interview_lead(stores, client, model, email, apps, result, stats):
    """An interview invitation about a job nothing tracks yet: the Applications row from the email (role, agency,
    contact, the message), at Screening; the caller then records the interview (Stage Interview scheduled, Next
    interview). The employer is often unnamed: Focus then asks the owner to add the details. None if not tracked."""
    text = f"Subject: {email['subject']}\n\n{email['body']}"
    try:
        lead = email.get('lead') or opportunity.extract(client, model, text, sender=email['from'], stats=stats)
    except Exception as error:  # noqa: BLE001 — the email's own facts are enough to track it
        print(f"Warning: interview email {email['id']} not read: {type(error).__name__}: {error}", file=sys.stderr)
        lead = {}
    linkedin = 'linkedin.com' in email['from'].lower()
    lead = {**lead, 'company': lead.get('company') or '', 'platform': 'LinkedIn' if linkedin else 'Email'}
    if (lead.get('recruiter_company') or '').lower() in PLATFORMS:
        lead['recruiter_company'] = ''
    if not lead.get('company') and not lead.get('recruiter_company'):
        lead['recruiter_company'] = _sender_org(email['from'])
    # No role named: who wrote, never the email's subject (opportunity.reply_title).
    if not (lead.get('title') or result.get('role')):
        sender = '' if linkedin or '<' not in email['from'] else person_name(re.sub(r'\s*<.*', '', email['from']).strip('" '))
        lead.update(title=opportunity.reply_title(lead.get('recruiter_company') or '', sender, lead['platform']), role_unknown=True)
    lead['title'] = lead.get('title') or result.get('role')
    if not linkedin and not lead.get('recruiter_email'):  # the next email from this person finds this job
        parsed = re.match(r'\s*"?([^"<]*)"?\s*<([^>]+)>', email['from'])
        name, address = parsed.groups() if parsed else ('', email['from'])
        lead['recruiter_email'] = address.strip()
        lead['recruiter_name'] = lead.get('recruiter_name') or person_name(name)
    try:
        row, _ = opportunity.track(stores, lead, text, source=email.get('source', 'Gmail'), event_source=email.get('source', 'Gmail'), talking=True,
                                   at=email['date'], gmail_id=email['id'], url=_url(lead, text, email),
                                   note=f"{result.get('summary') or 'Interview invitation'} (email: \"{email['subject'][:120]}\")", changes=changes_of({}, email))
    except Exception as error:  # noqa: BLE001
        print(f"Warning: interview email {email['id']} not tracked: {type(error).__name__}: {error}", file=sys.stderr)
        return None
    if row is not None:
        apps.append(row)
        if stats is not None:
            stats.setdefault('updates', []).append(f"Interview · {opportunity.label(lead)} — which job? Add details"[:140])
    return row


def new_lead(stores, client, model, email, apps, stats, on_new=None):
    """A recruiter's pitch -> a tracked recruiter lead (opportunity.track): (lines for Telegram, the lead's row or None)."""
    text = f"Subject: {email['subject']}\n\n{email['body']}"
    try:
        lead = email.get('lead') or opportunity.extract(client, model, text, sender=email['from'], stats=stats)   # lead: read already (the cloud run's decision)
    except Exception as error:  # noqa: BLE001 — one unreadable email must not stop the check
        print(f"Warning: recruiter email {email['id']} not read: {type(error).__name__}: {error}", file=sys.stderr)
        return [], None
    if not lead.get('is_opportunity'):
        return [], None
    row, _ = opportunity.track(stores, lead, text, source=email.get('source', 'Gmail'), event_source=email.get('source', 'Gmail'), at=email['date'],
                               gmail_id=email['id'], url=_url(lead, text, email), note=f"Recruiter email: \"{email['subject'][:120]}\"", changes=changes_of({}, email))
    if not row:
        return [], None
    apps.append(row)  # a second email in this batch about the same role matches it
    fit = on_new(_url(lead, text, email), {
        'title': opportunity.title(lead), 'company': lead.get('company') or '', 'location': lead.get('location') or '',
        'work_mode': lead.get('work_mode') or '', 'description': text[:8000]}, row) if on_new else None
    if stats is not None:
        # Why (5 Nov 2026, #3187): named as every other line of the check names it (mail_lines._job_name), so the desktop card joins it to
        # this email's row; opportunity.label() ("Role — Client via Agency") drew a second card. Telegram below keeps the full label.
        stats.setdefault('updates', []).append(f"🤝 Recruiter lead · {_job_name(row)}"[:140])
        note_job(stats, stats['updates'][-1], row)
    page = stores.link(row['id'])  # a store without pages (this Mac) has no link: the card shows none
    link = cards.join('', [f'<a href="{escape(page, quote=True)}">', cards.words('mail.inNotion'), '</a>']) if page else ''
    return [cards.block(cards.words('mail.newLead', {'label': escape(opportunity.label(lead))}),
                         cards.safe(cards.dot(lead.get('salary'), fit)), link,
                         cards.fact(cards.words('notice.nextStep'), cards.words('mail.setScreening')))], row
