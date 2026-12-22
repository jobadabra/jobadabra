"""Matching an email or calendar event to a tracked application: company, agency, contact names, ambiguity.
Guarded by tests/unit/ai/test_mail_match.py."""
import re
from datetime import datetime

from ..notion.funnel import PREPARED_STAGES
from .mail_read import _field, _is_calendar_address, _people, _role


ENDED = {'Rejected', 'Withdrawn', 'Closed', 'Dismissed', 'No response', 'Not seen'}
LEVELS = {'junior', 'intern', 'senior', 'staff', 'lead', 'principal', 'head'}   # left out of STOP's comparisons, yet what tells two such roles of one employer apart
STOP = {'senior', 'staff', 'lead', 'principal', 'engineer', 'the', 'and', 'for', 'with', 'remote', 'hybrid', 'of', 'm', 'f', 'd', 'w'}


def _ambiguous(apps, row, email):
    """True when the same employer or agency has another open role and the email doesn't name this one's title:
    one agency, two of your roles — the AI's pick is a guess then."""
    words = lambda text: set(re.findall(r'[a-z0-9]+', (text or '').lower()))
    org = lambda r: ' '.join(sorted(words(_field(r, 'company') or _field(r, 'via'))))
    mine = org(row)
    others = [r for r in apps if r is not row and org(r) == mine and _field(r, 'stage') not in ENDED]
    if not mine or not others:
        return False
    title = words(_role(row)) - STOP
    text = words(f"{email.get('subject', '')} {email.get('body', '')[:6000]}")
    level = words(_role(row)) & LEVELS
    twins = [r for r in others if words(_role(r)) & LEVELS != level and (words(_role(r)) - STOP <= title or title <= words(_role(r)) - STOP)]
    if twins and not (level and level <= text):
        return True   # Senior and Staff are all that tells them apart, and the email does not say this one's
    return bool(title) and len(title & text) < max(1, (len(title) + 1) // 2)


def _sender_org(sender):
    """"Huxley" from "Jaya <j.nejati@huxley.com>": the agency or company an email comes from."""
    domain = (re.search(r'@([\w.-]+)', sender or '') or [None, ''])[1].lower()
    # The name is the label before the country or generic ending, by position (fincruit.lu, huxley.co.uk, mail.huxley.ch): a list of endings to strip
    # missed every country not on it. Why (2 Nov 2026, ib review): with a reply titled by its sender, fincruit.lu read "Reply from Lu".
    parts = domain.split('.')[:-1]
    while len(parts) > 1 and parts[-1] in ('co', 'com', 'org', 'net', 'ac', 'gov'):
        parts.pop()
    org = parts[-1] if parts else ''
    return '' if org in PLATFORMS else org.capitalize()


# Where a message comes from, not who sends it: never an agency or employer.
PLATFORMS = {'linkedin', 'gmail', 'googlemail', 'google', 'outlook', 'hotmail', 'live', 'yahoo', 'icloud', 'me', 'proton',
             'protonmail', 'gmx', 'calendly', 'cal', 'zoom', 'teams', 'microsoft', 'xing', 'indeed', 'glassdoor'}


def _contact_names(row):
    """Full names written in the Contact field ("Alex Morgan · alex@yupe.io" -> "alex morgan")."""
    return {m.lower() for m in re.findall(r"\b[A-Z][a-zà-ÿ'-]+ [A-Z][a-zà-ÿ'-]+\b", _people(row))}


def person_name(value):
    """"Jayantie Nejati" from "Seosahai - Nejati, Jayantie" (Outlook's "Last, First" with a prefix)."""
    value = (value or '').strip()
    if ',' in value:
        last, first = value.split(',', 1)
        value = f"{first.strip()} {last.split('-')[-1].strip()}"
    return re.sub(r'\s+', ' ', value).strip()


def _names_person(row, text):
    """True if the text names this job's contact person: first and last name both, in any order or format."""
    words = set(re.findall(r'[a-zà-ÿ]+', text.lower()))
    for person in _people(row).split(' · '):
        if '@' in person:
            continue
        parts = {w for w in re.findall(r'[a-zà-ÿ]+', person_name(person).lower()) if len(w) >= 3}
        if len(parts) >= 2 and len(parts & words) >= 2:
            return True
    return False


def _nameless(row):
    """True when a job has no company, agency or contact: nothing in an email can say it is about this job's employer."""
    return not any(_field(row, name).strip() for name in ('company', 'via', 'contact'))


def _quotes_link(row, email):
    """True if the email quotes this job's own link, whole. Why (5 Nov 2026, #3316 review): a sender's site is no proof, as a board or job system looks
    like an employer's own site and serves many jobs; the person's answer in Focus names the job instead."""
    link = _field(row, 'url').strip().rstrip('/')
    text = f"{email.get('subject', '')} {email.get('body', '')[:6000]}"
    return bool(link) and bool(re.search(rf'{re.escape(link)}(?![\w-])', text, re.I))


def _names_it(row, email, whole=False):
    """True if the email names the application: its company, agency, contact (name or email), or comes from the
    domain of one of its contacts. A job with nothing to name is told by its link, never by its role."""
    if _nameless(row):   # Why (5 Nov 2026, #3316): a shared role put a rejection on the wrong job, and names a slug can't spell now leave more jobs here
        return _quotes_link(row, email)
    text = f"{email.get('from', '')} {email.get('subject', '')} {email.get('body', '')[:6000]}"
    if _matches(row, text, whole):
        return True
    domains = {d for d in re.findall(r'@([\w-]+\.[\w.-]+)', _people(row).lower())}
    sender = (re.search(r'@([\w.-]+)', email.get('from', '')) or [None, ''])[1].lower()
    squash = lambda value: re.sub(r'[^a-z0-9]', '', value.lower())
    orgs = [squash(n) for n in (_field(row, 'company'), _field(row, 'via')) if len(squash(n)) > 3]
    return bool(sender and (any(sender.endswith(d) for d in domains)  # a contact's own domain
                            or any(o in squash(sender.split('.')[0]) or squash(sender.split('.')[0]) in o
                                   for o in orgs if len(squash(sender.split('.')[0])) > 3)))  # agtalent.co.uk = AG Talent


def _matches(row, text, whole=False):
    """True if the text names this application's company, platform, a contact's name or email. `whole`: a company's first word alone is not its name."""
    text = text.lower()
    names = [n.lower() for n in (_field(row, 'company'), _field(row, 'via')) if len(n) > 2]
    names += [n.split()[0].lower() for n in names if len(n.split()[0]) >= 5 and not whole]
    names += sorted(_contact_names(row))
    emails = re.findall(r'[\w.+-]+@[\w-]+\.[\w.-]+', _people(row).lower())
    return (any(re.search(rf'(?<![\w]){re.escape(n)}(?![\w])', text) for n in names) or any(e in text for e in emails)
            or _names_person(row, text))


def _same_person(row, text):
    """True if the text carries a contact's email address of this application, or names one of its contacts."""
    emails = re.findall(r'[\w.+-]+@[\w-]+\.[\w.-]+', _people(row).lower())
    return any(e in text.lower() for e in emails) or _names_person(row, text)


def _by_mention(apps, text):
    """The single application this text names (company, platform or contact), or None."""
    found = [row for row in apps if _matches(row, text)]
    return found[0] if len(found) == 1 else None


def _about_tracked(apps, text):
    """True if the text names a tracked company, platform, contact, or a contact's email domain: then an
    unmatched email isn't a new, untracked application."""
    if any(_matches(row, text) for row in apps):
        return True
    domains = {d.split('.')[0] for row in apps for d in re.findall(r'@([\w-]+\.[\w.-]+)', _people(row).lower())}
    return any(d and d in text.lower() for d in domains)


def _event_text(event):
    address = lambda person: '' if _is_calendar_address(person.get('email')) else person.get('email', '')
    people = [f"{a.get('displayName', '')} {address(a)}" for a in event.get('attendees', [])]
    organizer = event.get('organizer') or {}
    return ' '.join([event.get('summary', ''), event.get('description', ''), event.get('location', ''),
                     address(organizer), organizer.get('displayName', ''), *people])


def _words(text):
    return re.findall(r'[^\W_]+', (text or '').casefold())


def of_company(row, company):
    """True when `company`, as an e-mail names it, is this job's employer or agency: the same name, or one is the start of the other ("Tour Guide", "Tour Guide GmbH")."""
    said = _words(company)
    for name in (_words(_field(row, 'company')), _words(_field(row, 'via'))):
        short = min(len(said), len(name))
        if short and (said[:short] == name[:short] or ''.join(said) == ''.join(name)):
            return True
    return False


def may_be_about(row, company, email):
    """Whether an e-mail that names `company` may be put on this job, or asked about with it: the job is that company's, or the e-mail has its whole name, its people or their domain.
    Why (14 Dec 2026, owner's screenshot): "check" in a rejection from another company matched Check Point Software, by the first word of its name (_matches)."""
    if not company or _nameless(row) or of_company(row, company) or _names_it(row, email, whole=True):
        return True
    text = ' '.join(_words(f"{company} {email.get('from', '')} {email.get('subject', '')} {email.get('body', '')[:6000]}"))
    labels = {d.split('.')[0] for d in re.findall(r'@([\w-]+\.[\w.-]+)', _people(row).lower())} - PLATFORMS
    return any(re.search(rf'(?<!\w){re.escape(" ".join(_words(label)))}(?!\w)', text) for label in labels)


def only_job(apps, company, role):
    """The one open application at the company an e-mail names, or None: none or several there, or the e-mail names another role (a word each has and the other lacks: the same title in another country)."""
    waiting = [row for row in apps if company and of_company(row, company) and _field(row, 'stage') not in {*ENDED, *PREPARED_STAGES, 'Saved'}]
    if len(waiting) != 1:
        return None
    return waiting[0] if same_role(role, _role(waiting[0])) else None


def same_role(named, title):
    """Whether a role as an e-mail names it can be this title: neither has a word the other lacks, and two levels that are both said must agree (Senior is not Staff)."""
    one, other = set(_words(named)), set(_words(title))
    if one & LEVELS and other & LEVELS and one & LEVELS != other & LEVELS:
        return False
    one, other = one - STOP, other - STOP
    return one <= other or other <= one


def said_role(role, email):
    """The role when the e-mail's own subject or text has its words, else '': a role the AI guessed names no job (A189, 22 Dec 2026)."""
    wanted = set(_words(re.sub(r'\([^)]*\)', ' ', role or '')))
    return role if wanted and wanted <= set(_words(f"{email.get('subject', '')} {email.get('body', '')[:6000]}")) else ""


def dismissed_recruiter(rows, email):
    """The recruiter's job the person dismissed without applying, when `email` is a newer message from its contact's address; else None.
    Only a Dismissed row: a Closed one had a later stage, which a return to Recruiter lead would overwrite. `rows`: the store's applications. The dismissal's time is the row's last change, so nothing written before it brings the job back."""
    sender = email.get('from', '')
    for row in rows:
        if _field(row, 'stage') != 'Dismissed' or _field(row, 'applied_on') or not _same_person(row, sender):
            continue
        when = lambda value: datetime.fromisoformat(str(value).replace('Z', '+00:00'))
        try:
            newer = when(email.get('date', '')) > when(_field(row, 'updated_at'))
        except (ValueError, TypeError):   # a time that cannot be read proves nothing: the job stays dismissed
            newer = False
        if newer:
            return row
    return None
