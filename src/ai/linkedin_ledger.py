"""One LinkedIn message, one item: the ledger shared by the two ways a LinkedIn message reaches the app, the direct read of LinkedIn messaging
(src/ai/linkedin_messages.py, read by desktop/lib/linkedin-messages.js) and LinkedIn's notification e-mail in Gmail (src/ai/mail_inbox.py).
Owner, 15 Dec 2026: "let's not rely on gmail. Let's read it directly from linkedin"; Gmail stays the backup when the direct read is off or fails.

Match rule (one place): the same sender (name, any case or accent) in the same conversation when both sides know it, at a time the other side
could have seen it. While the direct read works (a good read in the last FRESH_S), a LinkedIn notification mail younger than FRESH_S is left
for the direct read, which has the whole text; it is not marked seen, so if the direct read then fails the Gmail check takes it next time.
Holds names, conversation ids, times and message digests; never a message's text. Guard: tests/unit/ai/test_linkedin_messages.py."""
from datetime import datetime, timedelta, timezone
import hashlib
import json
import re
import sys
import unicodedata

from ..paths import DATA
from .mail_config import LINKEDIN_SENDERS

LEDGER = DATA / 'linkedin-messages.json'
FRESH_S = 4 * 3600          # the direct read runs every 3 h (desktop/lib/linkedin-messages.js EVERY_MS) plus its jitter
SLACK_S = 3600              # LinkedIn's mail is sent a little after the message; clocks differ
MAX_ITEMS, MAX_SEEN = 500, 3000
THREAD = re.compile(r'/messaging/thread/([A-Za-z0-9_=+-]{6,})')


def load(path=None):
    """The ledger at `path` (default LEDGER): {ok_at, seen, items}; a missing or broken file reads as empty."""
    path = path or LEDGER
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError):
        data = {}
    return {'ok_at': data.get('ok_at') or '', 'seen': list(data.get('seen') or []), 'items': list(data.get('items') or [])}


def save(ledger, path=None):
    """Write the ledger, keeping the newest MAX_SEEN keys and MAX_ITEMS items."""
    path = path or LEDGER
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({'ok_at': ledger['ok_at'], 'seen': ledger['seen'][-MAX_SEEN:], 'items': ledger['items'][-MAX_ITEMS:]}))


def name_key(name):
    """A person's name for matching: letters only, any case, accents dropped ("Zoë  Müller" == "zoe muller")."""
    plain = unicodedata.normalize('NFKD', str(name or '')).encode('ascii', 'ignore').decode() or str(name or '')
    return ' '.join(re.findall(r'[^\W\d_]+', plain.casefold()))


def when(value):
    """An ISO time as an aware datetime (UTC when it names no zone), or None when it is not one."""
    try:
        moment = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
    except (TypeError, ValueError):
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _now(now):
    return now or datetime.now(timezone.utc)


def working(ledger, now=None):
    """Whether the direct read had a good read recently enough to be trusted with LinkedIn's messages."""
    ok = when(ledger.get('ok_at'))
    return bool(ok) and timedelta(0) <= _now(now) - ok <= timedelta(seconds=FRESH_S)


def is_linkedin_mail(email):
    """Whether an email is LinkedIn's notification of a message or InMail (mail_config.LINKEDIN_SENDERS)."""
    sender = str(email.get('from') or '').lower()
    return any(address in sender for address in LINKEDIN_SENDERS)


def mail_sender(email):
    """The person a LinkedIn notification mail is about: its display name, without LinkedIn's own " via LinkedIn"."""
    shown = re.sub(r'\s*<[^>]*>\s*$', '', str(email.get('from') or '')).strip().strip('"\'')
    return name_key(re.sub(r'\s+via\s+linkedin\s*$', '', shown, flags=re.I))


def thread_of(text):
    """The LinkedIn conversation id a mail's text links to, or '' when it links none."""
    found = THREAD.search(str(text or ''))
    return found.group(1) if found else ''


def message_digest(text):
    """Hash complete message text after normalizing whitespace."""
    cleaned = ' '.join(str(text or '').split())
    return hashlib.sha256(cleaned.encode()).hexdigest() if cleaned else ''


def _mail_digest(email, sender):
    # Why (#4794): a truncated preview cannot identify a particular reply in a conversation.
    shown = re.fullmatch(r'([^:\n]+):\s*(.+?)\s+https://www\.linkedin\.com/messaging/thread/\S+', str(email.get('body') or '').strip(), re.S)
    if not shown or name_key(shown[1]) != sender or shown[2].endswith(('…', '...')):
        return ''
    return message_digest(shown[2])


def take_gmail_match(items, sender, thread, earliest, latest, text):
    """Consume one Gmail entry with complete text matching this direct message."""
    digest = message_digest(text)
    if not digest or not thread:
        return False
    for item in items:
        if item.get('thread') != thread or item.get('digest') != digest or item.get('matched'):
            continue
        if matches((item,), sender, thread, earliest, latest, 'gmail'):
            item['matched'] = True
            return True
    return False


def matches(items, sender, thread, earliest, latest, via):
    """An item the other way already recorded: same sender, same conversation when both know it, its time inside [earliest, latest]."""
    for item in items:
        if item.get('via') != via or not sender or item.get('sender') != sender:
            continue
        if thread and item.get('thread') and item['thread'] != thread:
            continue
        at = when(item.get('at'))
        if at and earliest <= at <= latest:
            return True
    return False


def from_gmail(emails, state, now=None, dry_run=False, path=None):
    """The Gmail check's emails without LinkedIn notification mails the direct read already has (marked seen: one item) and, while the direct
    read works, without fresh ones it will read itself (left unseen). Every LinkedIn mail the check keeps is noted, so the direct read skips it."""
    if not any(is_linkedin_mail(e) for e in emails):
        return emails
    ledger, now, kept, taken = load(path), _now(now), [], 0
    fresh = working(ledger, now)
    for email in emails:
        if not is_linkedin_mail(email):
            kept.append(email)
            continue
        sender, thread, at = mail_sender(email), thread_of(email.get('body')), when(email.get('date'))
        if at and matches(ledger['items'], sender, thread, at - timedelta(seconds=SLACK_S), at + timedelta(seconds=FRESH_S + SLACK_S), 'linkedin'):
            taken += 1
            if not dry_run:
                state['seen'].append(email['id'])
            continue
        if fresh and at and now - at < timedelta(seconds=FRESH_S):
            continue   # the direct read has the whole message; this mail waits for the next check
        kept.append(email)
        if not dry_run and at:
            ledger['items'].append({'via': 'gmail', 'sender': sender, 'thread': thread, 'at': at.isoformat(), 'digest': _mail_digest(email, sender)})
    if taken:
        print(f'Gmail: {taken} LinkedIn message mail(s) already read on LinkedIn', file=sys.stderr)
    if not dry_run:
        save(ledger, path)
    return kept
