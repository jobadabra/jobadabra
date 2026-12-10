"""Which route reads Gmail on this computer, in one place: Truto's verified Google app, else the app password (IMAP), else the Google sign-in.

Why (owner, 10 Dec 2026: "Truto for good", "leave the Google App Password implementation commented/disabled. Don't delete the code"): each older
route stays in the code with its tests, behind its own switch: GMAIL_THROUGH_IMAP below (off once Truto works, plan
docs/superpowers/plans/2026-12-10-gmail-truto.md 3/4) and google_scopes.GMAIL_THROUGH_GOOGLE (off since 8 Dec 2026). True brings a route back."""
from . import google_scopes
from .gmail_imap import GmailImap
from .gmail_truto import GmailTruto

GMAIL_THROUGH_IMAP = True
# Why (Gitar on #4585, 10 Dec 2026): the Truto reader is written from Truto's docs; the shapes it reads are proven only by the plan's probe on the
# owner's Truto account. Off until then; 3/4 turns it on and GMAIL_THROUGH_IMAP off in the same change.
GMAIL_THROUGH_TRUTO = False


def mail_reader(google=None):
    """A Gmail reader of a route that is connected and switched on (with `google`, the Google sign-in, for Calendar), else None."""
    truto = GmailTruto.from_env(calendar=google) if GMAIL_THROUGH_TRUTO else None
    if truto:
        return truto
    return GmailImap.from_env(calendar=google) if GMAIL_THROUGH_IMAP else None


def gmail_reader(google=None):
    """Who reads Gmail here: mail_reader, else the Google sign-in only where it may still read Gmail (GMAIL_THROUGH_GOOGLE), else None."""
    found = mail_reader(google)
    if found:
        return found
    return google if google and google_scopes.GMAIL in (google_scopes.offered() if google.scopes is None else google.scopes) else None
