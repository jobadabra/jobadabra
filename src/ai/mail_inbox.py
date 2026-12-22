"""The Gmail pass: search, classify, and decide for each new email (record, ask, lead or skip).
Guarded by tests/test_mail_run.py and tests/unit/ai/test_mail_shapes.py."""
import re
import sys

from .. import slow_read, tz
from ..notion import ledger
from ..notion.ledger import REPLY
from . import cost, linkedin_ledger, mail_triage, not_a_job, opportunity
from .mail_config import OUTREACH, TZ
from .mail_leads import TRACKABLE, _from_email, interview_lead, new_lead
from .mail_lines import _job_name, _label, _short, _who, ask, item, question
from .mail_match import ENDED, dismissed_recruiter, _about_tracked, _ambiguous, _by_mention, _nameless, _names_it, _names_person, _sender_org, may_be_about, of_company, only_job, said_role
from .mail_read import _field, _people, _unread_invitation, _when, classify, extra_query, query, verified_feedback
from .mail_record import changes_readable, gmail_link, record
from .mail_which import receipt


def mail_pass(stores, google, client, model, apps, index, state, days, stats, dry_run=False, now=None, rejected=None,
              on_new=None, linkedin_ledger_path=None):
    """Process new emails; returns (lines for Telegram, count classified). linkedin_ledger_path: the LinkedIn ledger beside the check's own state."""
    stats = stats if stats is not None else {}
    seen = set(state['seen'])
    found, job, other = [], [], []
    try:
        for message_query, limit in ((query(apps, days), 60), (extra_query(days), 30), (mail_triage.subject_query(days), 60)):
            found.extend(google.search(message_query, limit=limit))
        # Other new inbox email is triaged by the AI, in any language.
        job, other = mail_triage.new_from_inbox(google, client, days, set(found), seen | set(index[0]), stats)
    except slow_read.NoAnswer as error:
        stats['read_deferred'] = error
    if not dry_run:
        state['seen'] += other   # judged once: not about your job search
    ids = (i for i in dict.fromkeys(found + job) if i not in seen and i not in index[0])
    emails = []
    try:
        for message_id in ids:
            emails.append(google.message(message_id))
    except slow_read.NoAnswer as error:
        stats.setdefault('read_deferred', error)
    emails.sort(key=lambda message: message['date'])
    # LinkedIn's notification mails: one item with the direct read of LinkedIn messaging (src/ai/linkedin_ledger.py).
    emails = linkedin_ledger.from_gmail(emails, state, now=now, dry_run=dry_run, path=linkedin_ledger_path)
    return handle(stores, client, model, apps, index, state, emails, stats, dry_run, now, rejected, on_new)


def handle(stores, client, model, apps, index, state, emails, stats, dry_run=False, now=None, rejected=None, on_new=None, decided=None):  # noqa: C901 (Why: the Gmail pass's own per-email body moved as is out of mail_pass, whose complexity it had; split it in its own PR, not inside this feature)
    """Classify `emails` (dicts with id, from, subject, date, body; `source` and `link` for an item that is not a Gmail email, e.g. a LinkedIn
    message read directly) and record, ask, track a lead or skip each. Returns (lines for Telegram, count classified).
    decided: {index: result} already made elsewhere (the cloud run's decisions, src/ai/mail_cloud.py): no AI is asked here; a lead's reading comes with its email (`lead`)."""
    if not emails:
        return [], 0
    limited = False
    if decided is not None:
        results = decided
    else:
        try:
            results = classify(client, model, apps, emails, stats, not_a_job.examples(stores.events.list()))
        except Exception as error:  # noqa: BLE001 — only the spend limit is handled here
            if not cost.limit_reached(error):
                raise
            limited, results = True, without_ai(apps, emails)
            why = cost.stopped(error) or ('the AI limit is reached' if cost.cli_limit(error) else 'the Anthropic API spend limit is reached')
            print(f'Mail check: {why}. Only calendar invitations from a tracked job\'s '
                  'contact were read; the other emails stay unread for the next check.', file=sys.stderr)
    lines = []
    trail = []  # one record per email read: what it was, what the check concluded, and what it did — for the run's page
    def note(email, action, label='', changes='', link=''):
        record = {'subject': email.get('subject', ''), 'from': email.get('from', ''), 'at': email.get('date', ''),
                  'action': action, 'label': label, 'changes': changes, 'link': link or email.get('link') or gmail_link(email.get('id', ''))}
        # 'reviewed' is the placeholder a matched email starts with; the real outcome replaces it, so each email is
        # one record (an email read twice would otherwise appear twice, once with nothing done).
        if action == 'reviewed' and trail and trail[-1].get('action') == 'reviewed' and trail[-1].get('subject') == record['subject']:
            return
        if trail and trail[-1].get('subject') == record['subject'] and trail[-1].get('action') == 'reviewed':
            trail[-1] = record
            return
        trail.append(record)
    for i, email in enumerate(emails):
        if limited and i not in results:
            continue  # not read: not marked seen, so the next check (with AI) reads it
        result = results.get(i) or {'relevant': False}
        if email.get('invite_at') and result.get('relevant'):
            # The invitation's own start (its calendar part), never a time the AI read from the text. What it is stays the AI's word.
            # Why (14 Dec 2026, owner: "Web case is not an interview, just a meeting with one of my partners"): every relevant invitation was made an interview here.
            result['interview_at'] = email['invite_at']
        elif result.get('relevant'):  # an AI reading: never an impossible time (a wrong year), for any job or question
            result['interview_at'] = ledger.plausible_interview(tz.local_iso(result.get('interview_at'), result.get('interview_zone')), email['date'])
        unplaced = False   # a job made from this e-mail whose role nobody knows: its one line also asks for the details
        company = (result.get('company') or '').strip()
        ours = [r for r in apps if may_be_about(r, company, email)]   # never another company's job, matched or offered
        row = apps[result['application']] if result.get('relevant') and 0 <= result.get('application', -1) < len(apps) else None
        row = row if row in ours else None
        guess = None  # the job the AI picked but can't be trusted with: suggested when the owner is asked
        if row is not None and not _names_it(row, email):
            # The AI matched on the role alone (an SRE invitation from one agency, a DevOps pitch from another): an
            # email is attached to a job only if it names that job's company, agency or a contact.
            print(f"Not attached to {_label(row)}: the email ({email['from'][:60]}) names none of it", file=sys.stderr)
            guess, row = row, None
        elif row is not None and _ambiguous(apps, row, email):
            # The same agency or employer has another of your roles, and the email doesn't say which: ask.
            print(f"Not sure it's {_label(row)}: {_field(row, 'via') or _field(row, 'company')} has another open role", file=sys.stderr)
            guess, row = row, None
        # "We received your application" is about what was just sent (src/ai/mail_which.py): that decides over the AI's pick, and no later step overrides it.
        role = said_role(result.get('role'), email)   # only a role the email itself names can pick a job; one it does not still stops a mismatched one (only_job)
        said = receipt(apps, {**result, 'role': role}, email, company) if result.get('relevant') else None
        if said:
            row, guess = said
        named = not said and result.get('relevant') and not row and role and result.get('company') \
            and result.get('kind') in TRACKABLE
        if result.get('relevant') and not said and not row and not named:  # e.g. a scheduler email naming only the recruiter
            row = _by_mention(ours, f"{email['from']} {email['subject']} {email['body'][:1500]}")
        if dry_run:
            print(f"{email['date'][:16]} {email['subject'][:60]!r}: {result}")
            continue
        state['seen'].append(email['id'])
        if not result.get('relevant') and not result.get('not_hiring') and _unread_invitation(email):
            # The AI read a meeting invitation as "not about your applications" (2 Oct 2026: a Calendly booking from
            # "Blockdaemon DM" was dropped that way). A person invited the owner to a call: never a silent skip. Focus
            # asks which job it is (or that it is none); nothing is attached or created until the owner answers.
            invited = {**result, 'kind': 'Interview scheduled', 'interview_at': email.get('invite_at', ''),
                       'summary': f"Meeting invitation: {email['subject'][:90]}"}
            ask(stores, email, invited, None, index, lines, stats)
            note(email, 'asked', result.get('company') or '', "a meeting invitation; needs you in Focus (nothing moved)")
            continue
        if not result.get('relevant'):
            continue  # not about your applications: marked seen, never listed (a receipt or newsletter is not a finding)
        if row:
            note(email, 'reviewed', _job_name(row), link='')  # an outcome below replaces this: it says what was done
        if row and result.get('relevant') and re.search(r'transcript|recording', email['subject'], re.I):
            lines.append(item(row, 'Transcript', email['subject']))
            if stats is not None:
                stats.setdefault('loose', []).append(lines[-1])   # no event keeps it (src/ai/mail.py run)
        # Why (owner, 22 Dec 2026, A190): a dismissed recruiter is not in `apps`, so their next message was dropped. A new one puts the lead back; an older one does not.
        if not row and result.get('kind') == REPLY and (row := dismissed_recruiter(stores.applications.list(), email)):
            stores.applications.update(row['id'], {'stage': opportunity.LEAD_STAGE})
            row['stage'] = opportunity.LEAD_STAGE
            apps.append(row)
        if result.get('kind') == 'Other':
            note(email, 'reviewed', _job_name(row) if row else (result.get('company') or ''), 'nothing to record')
            continue
        if result.get('kind') == OUTREACH:
            if not row:
                made, lead_row = new_lead(stores, client, model, email, apps, stats, on_new)
                lines += made
                note(email, 'tracked', _job_name(lead_row) if lead_row else (result.get('company') or 'recruiter lead'), 'new lead; nothing else changed')
                continue
            result['kind'] = REPLY  # the same recruiter again, about a role already tracked
        if not row and result.get('kind') == 'Interview scheduled':
            # The same recruiter about the same call, by email and on LinkedIn: the job that has this person.
            same = [r for r in apps if _names_person(r, f"{email['from']} {email['subject']} {email['body'][:4000]}")]
            if len(same) == 1:
                row = same[0]
        # Why (5 Nov 2026, #3316): a nameless job the AI picked may be this very interview, so it is asked below, never tracked as a second job
        if not row and result.get('kind') == 'Interview scheduled' and not (guess and _nameless(guess)) and not _about_tracked(
                ours, f"{result['company']} {email['from']} {email['subject']} {email['body'][:1500]}"):
            # An interview for a job not tracked yet (often via an agency, the employer unnamed): track it from the
            # email and let Focus ask for the missing details, rather than drop it or name the job after the agency.
            row = interview_lead(stores, client, model, email, apps, result, stats)
            unplaced = row is not None
        if not row and named:
            # The email names a role: the job it is on (tracked, or on your list and applied to without marking it). None found: asked below.
            row = _from_email(stores, apps, result, email, stats, lines, on_new)
        row = row or (None if guess or said else only_job(apps, company, result.get('role')))
        if not row:
            # Not sure which job (or whether it's one you track): never guess, ask. Focus shows "Is this about …?"
            # with the likeliest job; the answer is applied by src/ai/reassign.py.
            text = f"{result.get('company') or ''} {email['from']} {email['subject']} {email['body'][:1500]}"
            candidates = [r for r in ours if of_company(r, company)] or [r for r in ours if _about_tracked([r], text)]
            suggested = guess or (candidates[0] if candidates else None)
            ask(stores, email, result, suggested, index, lines, stats)
            note(email, 'asked', _job_name(suggested) if suggested is not None else (result.get('company') or ''),
                 f"needs you in Focus (nothing moved; {result.get('kind')})")
            continue
        fields = {}
        known = index[0]
        already = email['id'] in known
        changed = record(stores, row, result['kind'], email['date'], email.get('source', 'Gmail'), email['id'],
                         f"{result['summary']} (email: \"{email['subject'][:120]}\")", index, result['interview_at'], now,
                         feedback_text=verified_feedback(result.get('feedback'), email['body']), email=email,
                         fields=fields)
        if not changed:
            note(email, 'duplicate', _job_name(row),
                 f"nothing new: this job already has a {result.get('kind')} event" if already
                 else f"nothing to record ({result.get('kind')})")
            continue
        when = _when(result['interview_at'] or '')
        extra = f" · {when.astimezone(TZ):%a %d %b %H:%M}" if when else ''
        # One e-mail, one line. Why (14 Dec 2026, owner's screenshot): an invitation for a new job was said twice, as a question and as an interview.
        lines.append(question(_who(row), result['summary'] + extra, step='mail.addDetails') if unplaced else item(row, result['kind'], result['summary'], extra.removeprefix(' · ')))
        _short(stats, result['kind'], row, extra, changes=changes_readable(fields))
        note(email, 'recorded', _job_name(row), changes_readable(fields))
        if changed == 'Rejected' and rejected is not None:
            rejected.append((row, email))
    if stats is not None:
        stats['emails'] = trail
    return lines, len(results) if limited else len(emails)


def without_ai(apps, emails):
    """Results for the emails that need no AI, when it is unavailable (spend limit): a calendar invitation (its .ics
    gives the time) sent by a contact of an open job, by their exact email address. Never a guess: the usual checks
    in mail_pass still apply (a second open role at that agency, or the contact on several jobs: Focus asks)."""
    results = {}
    for i, email in enumerate(emails):
        sender = (re.search(r'[\w.+-]+@[\w-]+\.[\w.-]+', email.get('from', '')) or [''])[0].lower()
        if not email.get('invite_at') or not sender or re.search(r'cancel|declin', email.get('subject', ''), re.I):
            continue
        jobs = [n for n, row in enumerate(apps) if _field(row, 'stage') not in ENDED
                and sender in re.findall(r'[\w.+-]+@[\w-]+\.[\w.-]+', _people(row).lower())]
        if jobs:
            one = len(jobs) == 1
            results[i] = {'relevant': True, 'application': jobs[0] if one else -1,
                          'company': _who(apps[jobs[0]]) if one else _sender_org(email['from']), 'role': '',
                          'kind': 'Interview scheduled', 'interview_at': email['invite_at'],
                          'summary': 'Calendar invitation (read without AI)', 'feedback': ''}
    return results
