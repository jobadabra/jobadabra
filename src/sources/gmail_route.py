"""Which route reads Gmail on this computer, in one place: Truto's verified Google app, else the app password (IMAP), else the Google sign-in.

Why (owner, 10 Dec 2026: "Truto for good", "leave the Google App Password implementation commented/disabled. Don't delete the code"): each older
route stays in the code with its tests, behind its own switch: GMAIL_THROUGH_IMAP below (off once Truto works, plan
docs/superpowers/plans/2026-12-10-gmail-truto.md 5/6) and google_scopes.GMAIL_THROUGH_GOOGLE (off since 8 Dec 2026). True brings a route back."""
from . import google_scopes
from .gmail_imap import GmailImap
from .gmail_truto import GmailTruto

# Off since Truto works (owner, 10 Dec 2026: "When Truto works (Recommended)"; the probe on the owner's mailbox passed on 11 Dec 2026).
GMAIL_THROUGH_IMAP = False
# On: the reader reads Gmail API's own message shapes, which Truto's proxy passes through unchanged; a hand probe on the owner's mailbox (11 Dec 2026,
# shapes looked at only, no capture kept) matched them. Gitar on #4585 asked for that check before switching on.
GMAIL_THROUGH_TRUTO = True
# Off (owner, 12 Dec 2026: "There is no point to have 2 different integrations", then "Gmail only (Recommended)"): interviews come from the invite emails
# Gmail already reads (google.gmail_email invite_at), so the mail check no longer reads Google Calendar through the separate Google sign-in. The Calendar
# pass (src/ai/mail_calendar.py) and the sign-in stay in the code with their tests; True brings them back. The app's copies: desktop/lib/gmail-truto.js
# READ_CALENDAR and desktop/renderer/pages/services-list.js READ_CALENDAR (a test ties all three).
READ_CALENDAR = False


def mail_reader(google=None):
    """A Gmail reader of a route that is connected and switched on (with `google`, the Google sign-in, for Calendar while READ_CALENDAR), else None."""
    calendar = google if READ_CALENDAR else None
    truto = GmailTruto.from_env(calendar=calendar) if GMAIL_THROUGH_TRUTO else None
    if truto:
        return truto
    return GmailImap.from_env(calendar=calendar) if GMAIL_THROUGH_IMAP else None


def gmail_reader(google=None):
    """Who reads Gmail here: mail_reader, else the Google sign-in only where it may still read Gmail (GMAIL_THROUGH_GOOGLE), else None."""
    found = mail_reader(google)
    if found:
        return found
    return google if google and google_scopes.GMAIL in (google_scopes.offered() if google.scopes is None else google.scopes) else None
