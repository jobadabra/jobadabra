"""Which job a "we received your application" e-mail is about: the one of that employer the app sent just before it, never a first match.

Why (A189, owner live, 22 Dec 2026): Doctolib's receipt for the sent "Senior SRE - Observability" job was written on a Staff job still at Kit ready, after the check had
said it was not sure. A receipt answers something that was sent, so what was just sent says which one; two that both fit are asked about.
Guarded by tests/unit/ai/test_mail_which_job.py."""
import json
import os
from datetime import datetime, timedelta

from ..notion.funnel import PREPARED_STAGES
from ..stores import base
from .mail_match import ENDED, _words, of_company, same_role
from .mail_read import _field, _role

AFTER_SEND, EARLY = timedelta(days=1), timedelta(minutes=5)   # a receipt follows its send within a day; the app writes its record a few minutes after the press at most, never longer
GENDER = {'m', 'f', 'd', 'w', 'x', 'h'}   # "(x/f/m)" is not part of a title


def sent_times():
    """{job's url key: when it was sent} from JOBADABRA_SENT, the desktop app's record of its last sends (desktop/lib/sent-jobs.js). {} when there is none (our servers, the CLI)."""
    try:
        return {base.url_key(each['url']): datetime.fromisoformat(each['at'].replace('Z', '+00:00')) for each in json.loads(os.environ.get('JOBADABRA_SENT') or '[]')}
    except (ValueError, KeyError, TypeError, AttributeError):
        return {}


def title(text):
    """A job title's or role's words, for an exact comparison: levels kept, the "(x/f/m)" letters left out."""
    return set(_words(text)) - GENDER


def _time(at):
    try:
        moment = datetime.fromisoformat(str(at).replace('Z', '+00:00'))
    except ValueError:
        return None
    return moment if moment.tzinfo else None


def after(rows, at, sent):
    """The rows whose recorded send came after an e-mail of time `at`."""
    when = _time(at)
    return [r for r in rows if when and (moment := sent.get(base.url_key(_field(r, 'url')))) and moment > when + EARLY]


def just_sent(rows, at, sent):
    """The rows sent just before an e-mail of time `at` (ISO text): by the app's own record of the send, else by the day the job was marked sent (that day or the one before)."""
    when = _time(at)
    if not when:
        return []
    timed = [r for r in rows if (moment := sent.get(base.url_key(_field(r, 'url')))) and moment.tzinfo and when - AFTER_SEND <= moment <= when + EARLY]
    if timed:
        return timed
    days = {when.date().isoformat(), (when.date() - timedelta(days=1)).isoformat()}
    return [r for r in rows if base.url_key(_field(r, 'url')) not in sent and _field(r, 'applied_on')[:10] in days and _field(r, 'stage') not in PREPARED_STAGES]


def receipt(apps, result, email, company, sent=None):
    """For an e-mail read as "Confirmation received": (row, None) the job it is for, (None, guess) ask which, or None when nothing was just sent to that employer (the usual matching decides)."""
    if result.get('kind') != 'Confirmation received' or not company:
        return None
    theirs = [r for r in apps if of_company(r, company) and _field(r, 'stage') not in ENDED]
    sent = sent_times() if sent is None else sent
    just = just_sent(theirs, email.get('date', ''), sent)
    if not just:
        later = after(theirs, email.get('date', ''), sent)
        return (None, later[0]) if later else None   # a receipt from before the send is not that send's: ask, never attach it
    role = title(result.get('role') or '')
    exact = [r for r in theirs if role and title(_role(r)) == role]
    if exact:
        # The e-mail names one title exactly. A job still waiting to be sent is never moved while another of this employer was just sent.
        fits = [r for r in exact if r in just] or [r for r in exact if _field(r, 'stage') not in PREPARED_STAGES]
    else:
        fits = [r for r in just if not role or same_role(result['role'], _role(r))]
    return (fits[0], None) if len(fits) == 1 else (None, (fits or exact or just)[0])
