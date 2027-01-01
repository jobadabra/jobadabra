"""How the check names and reports a job: ask() for an email it cannot place, the run's short update lines and Telegram headings.
Guarded by tests/test_mail_ask.py."""
from collections import namedtuple
from html import escape
import re

from .. import notification_cards as cards
from ..notion.ledger import REPLY
from . import opportunity
from .. import feedback as employer_feedback
from .mail_config import OUTREACH, YOU_REPLIED
from .mail_read import _field, _role
from .mail_record import changes_of


# ---- Not sure which job: ask ----
# An email the check can't place for certain becomes an event on no job, with "Needs you" and the job it would
# have picked ("Suggested job"): Focus asks "Is this about …?" and src/ai/reassign.py applies the answer.
EVENT_KIND = {OUTREACH: opportunity.LEAD_STAGE}


def ask(stores, email, result, suggested, index, lines, stats):
    kind = EVENT_KIND.get(result['kind'], result['kind'])
    subject = email['subject'][:120]
    stores.events.add('', kind, email['date'], source=email.get('source', 'Gmail'), source_id=email['id'], needs_you=True,
                      note=f"{result.get('summary') or kind} (email: \"{subject}\")"[:1990],
                      suggested_job=_field(suggested, 'url') if suggested is not None else '',
                      interview_at=result.get('interview_at') or '',
                      changes=changes_of({}, email, result.get('feedback') or '', read=result))
    index[0].add(email['id'])
    company = result.get('company') or ''
    guess = cards.words('mail.maybe', {'job': _label(suggested)}) if suggested is not None else cards.words('mail.noneThere', {'company': escape(company)}) if company else ''
    lines.append(question(company or email['subject'][:60], result.get('summary') or kind, guess))
    if stats is not None:
        stats.setdefault('updates', []).append(f"{kind} · {result.get('company') or subject[:60]} — which job?"[:140])


EMOJI = {YOU_REPLIED: '↩️', 'Confirmation received': '📬', REPLY: '💬', OUTREACH: '🤝', 'Interview scheduled': '🗓', 'Rejected': '❌', 'Offer': '🎉', 'Other': '•', employer_feedback.RECEIVED: '💬'}


SHORT_KIND = {'Confirmation received': 'Application received', YOU_REPLIED: 'You replied'}


def _short(stats, kind, row, extra='', changes=''):
    """One short plain line per recorded update, for the desktop app and the run's page: what was recorded on which job
    and — the part that was missing — what it changed there ("📬 Application received · Canonical — SRE · Stage Applied →
    Confirmation received; Confirmation email set")."""
    if stats is not None:
        detail = f" · {changes}" if changes else ''
        line = f"{EMOJI.get(kind, '•')} {SHORT_KIND.get(kind, kind)} · {_job_name(row)}{extra}{detail}"
        stats.setdefault('updates', []).append(line)
        note_job(stats, line, row)


def note_job(stats, line, row):
    """Keeps which job one update line is about, so a check with one update opens that job (A197)."""
    if _field(row, 'url'):
        stats.setdefault('update_jobs', {})[line] = _field(row, 'url')


def only_updated_job(stats):
    """The address of the one job a check updated, when it recorded one update and no more; else ''."""
    updates = (stats or {}).get('updates') or []
    return stats.get('update_jobs', {}).get(updates[0], '') if len(updates) == 1 else ''


def print_updates(stats):
    """One short line per update, for the desktop app's activity panel; with one update, its job first (the app's notice opens it, desktop/lib/pipeline-tasks.js mailResult)."""
    if not (stats or {}).get('updates'):
        return
    if only_updated_job(stats):
        print(f'Updated job: {only_updated_job(stats)}')
    print('Updates:')
    for line in stats['updates']:
        print(line)


def _job_name(row):
    """The job as every plain line of a check names it, its updates and its email trail: "Who — Role", unescaped.
    Why (5 Nov 2026, #3187): the desktop card joins an email to its update by this name (renderer/mail-report.js mailResults); a second
    wording (a lead's long label, or _label's HTML escaping of "R&D") drew one email as two cards. Telegram's HTML keeps _label."""
    role = re.sub(r'\s*\|\s*Remote\s*$', '', _role(row))[:70]
    return f"{_who(row)} — {role}"


def _who(row):
    """The employer, or for a recruiter lead with a hidden one, the agency."""
    return _field(row, 'company') or _field(row, 'via') or _field(row, 'contact').split(' · ')[0] or '?'


# ---- One line an update, grouped under one heading a kind ----
# Why (19 Dec 2026, owner's yes to the Telegram proposal via coordinator 27): each update had its own bold heading, so "Which job is this
# for?" was said 3-4 times in one message and a lead's sender twice ("Acme · Reply from Acme"). Now a producer gives an Item (its group and
# one line, "• <b>Who</b> · role: what"), and blocks() says each group once with its count: "Interviews (1)", "Which job is this for? (2)".
Item = namedtuple('Item', 'group line step', defaults=('',))
GROUP = {'Offer': 'offer', 'Interview scheduled': 'interview', 'Interview': 'interview', REPLY: 'reply', YOU_REPLIED: 'reply', OUTREACH: 'reply',
         employer_feedback.RECEIVED: 'reply', 'Rejected': 'rejected', 'Confirmation received': 'received', 'Applied': 'applied', 'Transcript': 'transcript'}
ORDER = ('offer', 'interview', 'reply', 'rejected', 'received', 'applied', 'transcript', 'other', 'which')
QUIET = ('interview', 'received', 'applied')   # the group heading already says what happened: no summary under it (a transcript keeps its subject: how the person finds that e-mail)
NEXT = {'which': 'mail.answerFocus', 'transcript': 'mail.downloadTranscript'}
BRIEF = 90


def _brief(text, most=BRIEF):
    """A summary as a short clause: its end period dropped, cut at a word with "…" past `most` characters."""
    text = re.sub(r'\s+', ' ', str(text or '')).strip().rstrip('.')
    return text if len(text) <= most else text[:most].rsplit(' ', 1)[0].rstrip(',;:') + '…'


def item(row, kind, summary='', when=''):
    """One recorded update as one line: "• <b>Who</b> · role: summary · when". The role always stays, even when it names the
    sender again ("Reply from Acme"): a real role can hold its company too ("Engineer at Acme"). An interview, a confirmation
    or a marked application says no summary. With no role, put the detail on its own line so it cannot become the job title (#4955)."""
    who, role, group = _who(row), escape(_role(row)[:60]), GROUP.get(kind, 'other')
    said = '' if group in QUIET else escape(_brief(summary))
    employer, date = f'• <b>{escape(who)}</b>', escape(when)
    detail = ' · '.join(filter(None, (said, date)))
    if not role:
        return Item(group, cards.raw(f'{employer}\n↳ {detail}' if detail else employer))
    tail = f'{role}: {said}' if said else role
    return Item(group, cards.dot(employer, tail, date))


def question(who, summary, guess='', step=''):
    """An e-mail the check could not place: "• <b>Who</b> · what it said", and its guess when there is one. `step`: a catalog key
    for a more exact next step than "answer in Focus" (a lead's e-mail: "Add details, paste the job link")."""
    said = escape(_brief(summary, 70))
    return Item('which', cards.join('', [f'• <b>{escape(who)}</b> · {said}{"." if guess and not said.endswith("…") else ""}', guess]), step)   # the guess is its own sentence


def blocks(lines):
    """The card's blocks: each group once, "<heading> (n)" with its lines and its next step, then any other line as it is
    (a rejection's review line)."""
    items, out = [line for line in lines if isinstance(line, Item)], []
    for group in ORDER:
        some = [each for each in items if each.group == group]
        if some:
            key = next((each.step for each in some if each.step), NEXT.get(group))   # the most exact step any line asks for
            step = [cards.fact(cards.words('notice.nextStep'), cards.words(key))] if key else []
            out.append(cards.block(cards.join('', [cards.words(f'mail.group.{group}'), f' ({len(some)})']), *[each.line for each in some], *step))
    return out + [line for line in lines if not isinstance(line, Item)]


def _label(row):
    return f"{escape(_who(row))} — {escape(_role(row))[:60]}"
