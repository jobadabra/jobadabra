#!/usr/bin/env python3
"""Gmail + Calendar -> the application ledger, read-only.

Each run (3 times a day by default, and 5 minutes after an application is marked Applied):

1. **Gmail**: searches recent mail from applicant-tracking systems, recruiter platforms and booking
   tools, plus mail naming a tracked company or role. Claude Haiku 5.5 classifies each new email
   (confirmation, reply, interview scheduled, rejection, offer, or not about an application) and
   matches it to an application. A recruiter pitching a new role ("Recruiter outreach") becomes a tracked
   recruiter lead (src/ai/opportunity.py: Applications row at Stage Recruiter lead, the message in its page,
   a Telegram line); their follow-ups then match it like any application. Matches become 📈 Application Events at the email's own time
   (Source Gmail, Source ID = message id, so an email is never logged twice), move Stage forward
   (never back), and fill Next interview when a time is stated. An event logged by hand for the same
   application, kind and day is linked to the email instead of duplicated.
2. **Calendar**: upcoming events that belong to an application (company, platform, or a contact's
   email among the attendees) set Next interview and an Interview scheduled event. The evening
   before (and the morning of) an interview, Telegram gets a prep message; a few hours after it,
   a nudge to send the transcript for an interview review.

Gmail is read through Truto's verified Google app when connected (src/sources/gmail_truto.py), else over IMAP with an app password
(src/sources/gmail_imap.py, while gmail_route.GMAIL_THROUGH_IMAP is on), else through the Google sign-in: src/sources/gmail_route.py.
A Telegram summary lists what changed. Nothing in Gmail or Calendar is modified.

Usage:
  python -m src.ai.mail [--days 2] [--send] [--dry-run] [--no-calendar]
"""
import argparse
from datetime import datetime, timezone
import sys
import time

from .. import run_log, slow_read, telegram, notification_cards as cards
from .. import tgcard  # noqa: F401 — desktop/test/fixtures/engine_messages.py reaches mail.tgcard for its engine/parser contract fixtures.
from ..sources.google import Google
from ..sources import gmail_route
from ..sources.gmail_route import mail_reader
from ..sources.google_scopes import CALENDAR, GMAIL, PART_NAMES, WHAT_IT_LOSES, MissingScope, offered
from ..stores import open_stores
from . import cost
from .. import feedback as employer_feedback

from .mail_config import (  # noqa: F401 — re-exported: callers and tests use `mail.<name>`
    BATCH, DEFAULT_MODEL, INVITES, INVITE_MAILS, KINDS, LINKEDIN_SENDERS, OUTREACH, RANK, RECRUITER_DOMAINS, SCHEMA,
    SENDER_DOMAINS, STATE_FILE, SYSTEM, TERMINAL, TZ, YOU_REPLIED,
)
from .mail_read import (  # noqa: F401 — re-exported: callers and tests use `mail.<name>`
    _field, _role, _unread_invitation, _when, applications, classify, extra_query, ledger_key, listing, load_state, query,
    save_state, verified_feedback,
)
from .mail_record import (  # noqa: F401 — re-exported: callers and tests use `mail.<name>`
    MOVED, MOVED_FIELDS, _events_index, _moment, _near, _plain, _stage_for, _value, advance, fill_sent_days,
    changes_of, changes_readable, gmail_link, record,
)
from .mail_since import Since
from .mail_lines import (  # noqa: F401 — re-exported: callers and tests use `mail.<name>`
    EMOJI, EVENT_KIND, SHORT_KIND, _label, _short, _who, ask, blocks, item, print_updates, question,
)
from .mail_match import (  # noqa: F401 — re-exported: callers and tests use `mail.<name>`
    ENDED, PLATFORMS, STOP, _about_tracked, _ambiguous, _by_mention, _contact_names, _event_text, _matches, _nameless, _names_it,
    _names_person, _same_person, _sender_org, person_name,
)
from .mail_leads import (  # noqa: F401 — re-exported: callers and tests use `mail.<name>`
    TRACKABLE, _from_email, interview_lead, new_lead,
)
from .mail_inbox import (  # noqa: F401 — re-exported: callers and tests use `mail.<name>`
    mail_pass, without_ai,
)
from .mail_sent import (  # noqa: F401 — re-exported: callers and tests use `mail.<name>`
    EMAIL, SENT_MAX, contacts, review_rejections, sent_pass, sent_query,
)
from .mail_calendar import (  # noqa: F401 — re-exported: callers and tests use `mail.<name>`
    Notes, calendar_pass, prep_message, reminders, reviewed_since,
)
from .linkedin_ledger import LEDGER as _LEDGER
from .mail_failure import (  # noqa: F401 — re-exported: callers and tests use `mail.<name>`
    NOT_CHECKED, NOT_CHECKED_OPENAI, failure_cause, failure_warning, not_checked,
)


LINKEDIN_LEDGER = _LEDGER.name   # beside the check's state file: the same file in the app (src/ai/linkedin_ledger.py), a test's own folder in a test


def _allowed(google, part):
    """False when the user left this part of the Google sign-in unticked (unknown = allowed until Google refuses)."""
    granted = getattr(google, 'scopes', None)
    return granted is None or part in granted


def reader(read_budget=None, after=None):
    """Where the check reads mail: the Gmail route src/sources/gmail_route.py picks (Truto, then the app password while it is
    switched on), with Calendar through the Google sign-in if there is one; otherwise the Google sign-in alone (Calendar only while
    google_scopes.GMAIL_THROUGH_GOOGLE is off). None: nothing connected. The desktop supplies a budget for relay reads. `after` (epoch seconds): searches ask only for mail since then."""
    deadline = time.monotonic() + read_budget if read_budget is not None else None
    google = Google.from_env()
    found = mail_reader(google) or google
    if deadline is not None and isinstance(found, gmail_route.GmailTruto):
        found.read_deadline = deadline
    return Since(found, after) if after and found else found


def reads_calendar(found):
    """Whether the check reads Google Calendar with this reader: only while src/sources/gmail_route.py READ_CALENDAR is on (off since 12 Dec 2026),
    whatever reads mail, even the Google sign-in alone when no Gmail route is connected (Gitar on #4623); then as the reader says."""
    return gmail_route.READ_CALENDAR and getattr(found, 'reads_calendar', True)


def _no_gmail(gaps):
    """No Gmail to read: a part left unticked on Google's screen (a gap), or a Calendar-only sign-in and no app password yet."""
    if GMAIL in offered():
        gaps.append(MissingScope(GMAIL))
    else:   # the Google sign-in reads Calendar only (google_scopes.GMAIL_THROUGH_GOOGLE): Gmail needs its app password
        print('Gmail: not connected, so replies are not read. Settings → Connections → Gmail.')


def _send_updates(lines, stats, send_items, send):
    """The check's lines as a card. `stats['loose']`: those no job event keeps (a call's transcript is ready): the daily message cannot say them, so they go by themselves with `send`."""
    apart = [line for line in lines if any(line is each for each in (stats or {}).get('loose', []))] if send_items else []   # one sender: one card
    for some, out in (([line for line in lines if not any(line is each for each in apart)], send_items or send), (apart, send)):
        if some:
            out(cards.card(cards.words('mail.title'), cards.words('mail.updates', count=len(some)), blocks(some), emoji='📧'))


def _fill_days(stores, apps, index, now, dry_run):
    """Recent confirmed jobs without the day they were sent get it (src/ai/mail_record.py fill_sent_days); said in the log when it did."""
    filled = 0 if dry_run else fill_sent_days(stores, apps, index, now)
    if filled:
        print(f'Gmail: {filled} confirmed application(s) got the day they were sent')


def run(tracker, google, *, client=None, model=DEFAULT_MODEL, days=2, send=None, calendar=True, dry_run=False,
        now=None, state_path=STATE_FILE, stats=None, on_new=None, always_report=False, stores=None, send_reminder=None, send_items=None):
    """always_report: a check answers even when there's nothing new. Off for the mail workflow, which the app
    dispatches for "Check Gmail now": a quiet check says so in the app and on its ⏱️ Search runs row, and a
    Telegram message for every check someone started is noise (1 Oct 2026).
    stores: the active store (src/stores); by default the one open_stores() picks, on `tracker` when one is given.
    send_reminder: how the interview prep message goes (the CLI: at once, under the person's "Interview reminder" switch, owner 8 Nov 2026); by default `send`.
    send_items: how the recorded items and questions go (the CLI: left to the app's daily message where it has joined, src/notify.py IN_DAILY); by default `send`."""
    stats = stats if stats is not None else {}
    stores = stores or open_stores(tracker=tracker)
    state = load_state(state_path, ledger_key(stores))
    apps = applications(stores)
    index = _events_index(stores)
    _fill_days(stores, apps, index, now, dry_run)
    if client is None:
        from . import engine
        client = engine.client(action='mail')
    rejected = []
    lines, count, notes, gaps = [], 0, [], []   # gaps: parts the user left unticked; each is said once and the other part still runs
    if _allowed(google, GMAIL):
        print('Gmail: reading new emails…')
        try:
            lines, count = mail_pass(stores, google, client, model, apps, index, state, days, stats, dry_run, now, rejected,
                                     None if dry_run else on_new, linkedin_ledger_path=state_path.with_name(LINKEDIN_LEDGER))
            stats.update(pending=count, done=count)
            if 'read_deferred' not in stats:
                sent_pass(stores, google, apps, index, days, stats, dry_run)  # your own replies: for Focus's follow-ups
        except MissingScope as gap:
            gaps.append(gap)
    else:
        _no_gmail(gaps)
    if calendar and _allowed(google, CALENDAR):
        print('Gmail: checking the calendar…')
        try:
            cal_lines, notes = calendar_pass(stores, google, client, model, apps, index, state, stats, now, dry_run)
            lines += cal_lines
        except slow_read.NoAnswer as error:
            stats.setdefault('read_deferred', error)
        except MissingScope as gap:
            gaps.append(gap)
    elif calendar:
        gaps.append(MissingScope(CALENDAR))
    for gap in gaps:   # the part's own line in the log, the run row and the app; the part that was allowed keeps its results
        print(f'Gmail: {PART_NAMES[gap.part]} was not allowed in the Google sign-in, so {WHAT_IT_LOSES[gap.part]}. '
              'Settings → Connections → Google Calendar → Reconnect.')
        stats.setdefault('gaps', []).append(failure_warning(gap))
    if not dry_run:
        save_state(state, state_path)
        lines += review_rejections(stores, client, rejected, stats)
    if send and lines:
        _send_updates(lines, stats, send_items, send)
    elif send and always_report and not notes and 'read_deferred' not in stats:
        send(cards.card(cards.words('mail.checked'), cards.words('mail.newEmails', count=count) if count else cards.words('mail.none'),
                         [cards.words('mail.noChanges')] if count else [], emoji='📧'))
    for note in notes:
        if send:
            (send_reminder if send_reminder and getattr(notes, 'is_prep', lambda _: False)(note) else send)(note)   # only the prep message is the reminder; the after-call nudge stays an ordinary message
    if not dry_run:
        print_updates(stats)
    usd = (stats or {}).get('usd', 0.0)
    return f'Mail: {count} new email(s) classified, {len(lines)} update(s), {len(notes)} reminder(s) (${usd:.3f})'


def skipped_line(error):
    """The one sentence of a check that is skipped, not failed (no connection, no answer in time, the user's Claude Code stopped, the API spend limit), or None for an error that is a real failure."""
    if failure_cause(error) == 'offline':   # said once, the check ends ok and the next one tries again (src/offline.py)
        return 'Mail check skipped: no connection; it tries again at the next check'
    if isinstance(error, slow_read.NoAnswer):   # asked twice; the emails not finished are not marked seen, so the next check reads them
        return f'Mail check skipped: {error}; it tries again at the next check'
    if failure_cause(error) == 'unusable':   # the same: nothing is marked seen, the next check reads them (APP-6H)
        return "Mail check skipped: the AI's answers could not be used; the emails stay unread and the next check reads them"
    if cost.cli_limit(error):  # the user's Claude Code: its plan's usage window, or it is signed out
        return f'Mail check skipped: {error}'
    if cost.limit_reached(error):
        return (f'Mail check skipped: the Anthropic API spend limit is reached ({error}). '
                'Raise it in the Anthropic console, or it resumes when the limit resets.')
    return None


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--days', type=int, default=2, help='how far back to search Gmail')
    parser.add_argument('--after', type=int, help='search only for mail since this moment (epoch seconds)')
    parser.add_argument('--send', action='store_true', help='send the summary and reminders to Telegram')
    parser.add_argument('--dry-run', action='store_true', help='classify and print; write nothing')
    parser.add_argument('--no-calendar', action='store_true')
    parser.add_argument('--read-budget', type=float, help='seconds available for Gmail relay reads')
    parser.add_argument('--always-report', action='store_true',
                        help='with --send: answer even when nothing is new (a check someone started)')
    parser.add_argument('--log-run', action='store_true',
                        help='log this check to Notion ⏰ Search runs even without --send (the desktop app always does)')
    args = parser.parse_args(argv)
    google = reader(args.read_budget, args.after)
    if not google:
        print('Gmail + Calendar is off: Google is not connected or JOBADABRA_DISABLE includes mail. '
              'See README → Gmail and Calendar.')
        return 0
    stores = open_stores()  # the active store: this Mac's (sqlite) or Notion; JOBADABRA_STORE picks it
    sender = reminder_sender = items_sender = None
    from ..features import disabled
    if args.send and not disabled('telegram'):
        token, chat_id = telegram.credentials()
        sender = lambda text: telegram.deliver(text, token, chat_id, **cards.delivery(text))
        items_sender = lambda text: telegram.deliver(text, token, chat_id, kind='mail', **cards.delivery(text))
        # Why (8 Nov 2026, owner: "an e-mail for every automation"): a prep reminder (the evening before, the morning of) was e-mailed as 'activity', held for the digest and under no switch, so it could arrive after the interview.
        # Now it goes at once under `app-reminder`, which the person's Interview reminder switch holds (src/notify.py mail_off).
        reminder_sender = lambda text: telegram.deliver(text, token, chat_id, urgent=True, mail='app-reminder', **cards.delivery(text))
    stats = {}
    logged = (args.send or args.log_run) and not args.dry_run
    if logged:
        run_log.auto_begin(stores)  # the check's run row opens when it starts, on any store
    log = run_log.new_run('mail')

    def log_check(warning=None):  # one ⏰ Search runs row per check: what it read, what it recorded, the cost
        log['mail'] = {key: value for key, value in stats.items() if key not in ('updates', 'emails', 'gaps', 'loose', 'read_deferred')}
        log['updates'] = stats.get('updates', [])
        log['emails'] = stats.get('emails', [])  # every email read: its subject, its link, and what the check did with it
        log['seconds'] = int((datetime.now(timezone.utc) - datetime.fromisoformat(log['started_at'])).total_seconds())
        log['warnings'] += stats.get('gaps', [])   # a part left unticked: said on the run row, the rest of the check is kept
        if warning:
            log['warnings'].append(warning)
        url = run_log.log_run(stores, log)
        if url:
            print(f'Cronjob run logged: {url}')

    from .. import run_result
    try:
        from ..paths import jobs_db
        from . import added  # jobs tracked from an email get facts and a fit score, like found ones
        print(run(None, google, days=args.days, send=sender, calendar=not args.no_calendar and reads_calendar(google), dry_run=args.dry_run,
                  stats=stats, on_new=added.hook(stores, jobs_db(), log),
                  always_report=args.always_report, stores=stores, send_reminder=reminder_sender, send_items=items_sender))
        deferred = stats.get('read_deferred')
        if deferred:
            run_result.note_mail(failure_cause(deferred))
            print(skipped_line(deferred))
        if logged:
            log_check(failure_warning(deferred) if deferred else None)
    except Exception as error:  # noqa: BLE001 — a spend limit is expected, not a crash
        # Noted before the run row is written, so the result file carries the code and not only the sentence.
        if failure_cause(error):
            run_result.note_mail(failure_cause(error))
        if logged:
            log_check(failure_warning(error))
        if 'invalid_grant' in str(error):
            message = ('⚠️ The Google sign-in for Gmail and Calendar has expired (Google limits apps in testing mode '
                       'to 7 days). On the Mac, in the repo, run: python3 -m src.sources.google auth --github '
                       '(add --client-json <file> if you use your own Google app)')
            print(message)
            if sender:
                sender(cards.safe(cards.canonical(message, cards.words('mail.expired'))))
            return 0
        line = skipped_line(error)
        if line:
            print(line)
            return 0
        raise
    return 0


if __name__ == '__main__':
    sys.exit(main())