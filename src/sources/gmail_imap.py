"""Gmail read through IMAP with an app password: the same search / message / snippet / profile as src/sources/google.py.

Why (owner, 8 Dec 2026): reading Gmail through Google's API needs gmail.readonly, a restricted scope whose yearly paid security
assessment no independent developer can afford ("IMAP + app password (Recommended)"). IMAP with an app password needs no Google
review. Read-only: the All Mail folder is opened with EXAMINE and every body is fetched with BODY.PEEK, so nothing is marked read.

- Search: Gmail's own search words through X-GM-RAW, so the queries of src/ai/mail_read.py work unchanged.
- Folder: All Mail, found by its \\All flag (its name is translated: "[Gmail]/Alle Nachrichten").
- Ids: X-GM-MSGID in hex, which is the Gmail API's message id, so an email logged before is never logged twice.
- The app password: this computer's secret store only (`jobadabra.gmail.app-password`), never in a log, the store or Notion.
Plan: docs/superpowers/plans/2026-12-08-gmail-imap.md.

Usage (the app's Settings → Gmail, desktop/lib/gmail-imap-handlers.js):
  python -m src.sources.gmail_imap check [--save]   # {"address", "password"} as JSON on stdin, never the command line; one sign-in; one JSON line
                                                   # out: {"ok": true, "email"} or {"ok": false, "code", "said"}; --save keeps both after a sign-in
  python -m src.sources.gmail_imap forget          # removes both items (Settings → Gmail → Disconnect)"""
import argparse
import email
import email.errors
import email.policy
import base64
import imaplib
import json
import os
import re
import sys
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

from .. import secret_store
from .google import body_text, calendar_text, invite_start
from .google_scopes import CALENDAR, GMAIL, MissingScope

HOST, PORT = 'imap.gmail.com', 993
KEYCHAIN = {'GMAIL_ADDRESS': 'jobadabra.gmail.address', 'GMAIL_APP_PASSWORD': 'jobadabra.gmail.app-password'}
SNIPPET_BYTES = 32768   # the start of an email is enough for the inbox triage's short preview
# Gmail's system labels in IMAP (X-GM-LABELS) and their Gmail API names, which the mail check reads ('SENT' in src/ai/mail_sent.py).
SYSTEM_LABELS = {'\\Inbox': 'INBOX', '\\Sent': 'SENT', '\\Important': 'IMPORTANT', '\\Starred': 'STARRED', '\\Draft': 'DRAFT',
                 '\\Spam': 'SPAM', '\\Trash': 'TRASH'}
ITEM = re.compile(rb'"((?:[^"\\]|\\.)*)"|([^\s()]+)')


class NoAllMail(RuntimeError):
    """The account shows no All Mail folder over IMAP (Gmail → Settings → Labels → All Mail → Show in IMAP is off)."""


class GmailImapRefused(RuntimeError):
    """Gmail refused the sign-in. `code` is the IMAP response code in brackets (AUTHENTICATIONFAILED: a wrong or revoked app
    password) or ''; the text is Gmail's own answer, which never holds the password."""

    def __init__(self, text):
        found = re.search(r'\[([A-Z-]+)\]', text)
        self.code = found.group(1) if found else ''
        super().__init__(f'Gmail refused the sign-in: {text}')


def api_id(gm_msgid):
    """The Gmail API's id of an email from its X-GM-MSGID: the same number in lowercase hex."""
    return format(int(gm_msgid), 'x')


def msgid(api_message_id):
    """The X-GM-MSGID to search for an email the Gmail API names by `api_message_id` (hex); a non-hex id raises ValueError."""
    return int(api_message_id, 16)


def credentials():
    """(address, app password) from the environment (Always on) or this computer's secret store, or None."""
    address, password = (os.getenv(name) or secret_store.get(service) for name, service in KEYCHAIN.items())
    password = re.sub(r'\s+', '', password or '')   # Google shows it as four groups of four letters
    return (address.strip(), password) if address and password else None



def gmail_reader(google=None):
    """Who reads Gmail here: the app password when one is saved (with `google`, the Google sign-in, for Calendar), else the Google
    sign-in only where it may still read Gmail (src/sources/google_scopes.py GMAIL_THROUGH_GOOGLE), else None."""
    imap = GmailImap.from_env(calendar=google)
    if imap:
        return imap
    from . import google_scopes
    return google if google and google_scopes.GMAIL in (google_scopes.offered() if google.scopes is None else google.scopes) else None

def _text(value):
    return value.decode(errors='replace') if isinstance(value, bytes) else value


def _header(message, name):
    try:
        return str(message.get(name) or '')
    except (email.errors.MessageError, ValueError, IndexError):   # a malformed header is read as empty, the email still is
        return ''


def _text_in(data, charset):
    """Bytes in their declared charset, utf-8 when Python has no text codec by that name (x-unknown, base64): it raised LookupError, read as "no such email" (#4552)."""
    try:
        return data.decode(charset or 'utf-8', errors='replace')
    except LookupError:
        return data.decode('utf-8', errors='replace')


def _payload(part):
    """One MIME part in the Gmail API's payload shape, so google.body_text and calendar_text read IMAP mail unchanged."""
    node = {'mimeType': part.get_content_type(), 'filename': part.get_filename() or '', 'body': {}}
    if part.is_multipart():
        node['parts'] = [_payload(child) for child in part.iter_parts()]
    elif node['mimeType'].startswith('text/') or node['filename'].lower().endswith('.ics'):
        data = part.get_payload(decode=True) or b''
        text = _text_in(data, part.get_content_charset())
        node['body']['data'] = base64.urlsafe_b64encode(text.encode()).decode()
    return node


def _labels(fields):
    names = [_text(re.sub(rb'\\(.)', rb'\1', q) if q else a) for q, a in ITEM.findall(fields.get('X-GM-LABELS', b''))]   # Gmail quotes "\\Sent"
    labels = [SYSTEM_LABELS.get(name, name) for name in names]
    if '\\Seen' not in _text(fields.get('FLAGS', b'')):
        labels.append('UNREAD')
    return labels


def _fields(head):
    """{name: raw value} of one FETCH answer's items (the body comes separately, as its literal)."""
    fields = {}
    for name, value in re.findall(rb'(UID|X-GM-MSGID|INTERNALDATE) ("[^"]*"|\d+)', head):
        fields[name.decode()] = value.strip(b'"')
    for name, value in re.findall(rb'(X-GM-LABELS|FLAGS) \(((?:"(?:[^"\\]|\\.)*"|[^"()])*)\)', head):   # a quoted label may hold ")"
        fields[name.decode()] = value
    return fields


class GmailImap:
    """Gmail over IMAP. `calendar`: the Google sign-in (src/sources/google.py) when one is connected; Calendar is read through it."""

    def __init__(self, address, password, connect=None, calendar=None):
        self.address, self._password, self.calendar = address, password, calendar
        self._connect = connect or (lambda: imaplib.IMAP4_SSL(HOST, PORT, timeout=30))
        self._imap, self._uids = None, {}

    def __repr__(self):   # never the password
        return f'GmailImap({self.address!r})'

    @classmethod
    def from_env(cls, calendar=None):
        from ..features import disabled
        if disabled('mail'):  # JOBADABRA_DISABLE=mail
            return None
        found = credentials()
        return cls(*found, calendar=calendar) if found else None

    @property
    def scopes(self):
        """The parts this reader has (src/ai/mail.py asks): Gmail, and Calendar when the Google sign-in allowed it."""
        google = self.calendar
        allowed = google is not None and (getattr(google, 'scopes', None) is None or CALENDAR in google.scopes)
        return (GMAIL, CALENDAR) if allowed else (GMAIL,)

    @property
    def reads_calendar(self):
        return self.calendar is not None

    def need(self, part):
        if part not in self.scopes:
            raise MissingScope(part)

    # ---------- the connection ----------

    def _conn(self):
        if self._imap is None:
            imap = self._connect()
            try:
                imap.login(self.address, self._password)
            except imaplib.IMAP4.error as error:
                imap.shutdown()
                raise GmailImapRefused(_text(error.args[0] if error.args else '')) from None   # no traceback that could carry the password
            opened = False
            try:
                self._open_all_mail(imap)
                opened = True
            finally:
                if not opened:   # no All Mail: the connection is closed, not left open
                    imap.logout()
            self._imap = imap
        return self._imap

    def _open_all_mail(self, imap):
        kind, lines = imap.list()
        for line in lines if kind == 'OK' else []:
            found = re.match(rb'\(([^)]*)\) (?:"[^"]*"|NIL) (.+)$', line or b'')
            if found and b'\\All' in found.group(1).split():
                kind, _ = imap.select(found.group(2).decode(), readonly=True)
                if kind == 'OK':
                    return
        raise NoAllMail('Gmail has no All Mail folder over IMAP: in Gmail, Settings → Labels → All Mail → Show in IMAP.')

    def close(self):
        if self._imap is not None:
            try:
                self._imap.logout()
            except (OSError, imaplib.IMAP4.error):
                pass
            self._imap = None

    def _uid_search(self, *criteria, literal=None):
        imap = self._conn()
        imap.literal = literal
        kind, data = imap.uid('SEARCH', *criteria)
        if kind != 'OK':
            raise RuntimeError(f'Gmail search failed: {_text(data[0] if data else "")}')
        return [int(uid) for uid in b' '.join(d for d in data if d).split()]

    def _fetch(self, uids, items):
        """[(fields, body bytes or None)] of each email, by UID."""
        kind, data = self._conn().uid('FETCH', ','.join(map(str, uids)), items)
        if kind != 'OK':
            raise RuntimeError(f'Gmail fetch failed: {_text(data[0] if data else "")}')
        found = []
        for item in data:
            if isinstance(item, tuple):
                found.append((_fields(item[0]), item[1]))
            elif item and item != b')':
                found.append((_fields(item), None))
        return found

    def _uid(self, message_id):
        if message_id not in self._uids:
            uids = self._uid_search('X-GM-MSGID', str(msgid(message_id)))
            if not uids:
                raise LookupError(f'No Gmail email {message_id}')
            self._uids[message_id] = uids[0]
        return self._uids[message_id]

    # ---------- what the mail check reads ----------

    def search(self, query, limit=50):
        """Message ids (Gmail API form) matching a Gmail search, newest first."""
        self.need(GMAIL)
        uids = sorted(self._uid_search('CHARSET', 'UTF-8', 'X-GM-RAW', literal=query.encode()), reverse=True)[:limit]
        if not uids:
            return []
        found = {int(f['UID']): api_id(f['X-GM-MSGID']) for f, _ in self._fetch(uids, '(UID X-GM-MSGID)')}
        for uid, message_id in found.items():
            self._uids[message_id] = uid
        return [found[uid] for uid in uids if uid in found]

    def _read(self, message_id, body):
        fetched = self._fetch([self._uid(message_id)], f'(UID X-GM-MSGID X-GM-LABELS FLAGS INTERNALDATE {body})')
        fields, data = next(((f, d) for f, d in fetched if d is not None), (None, None))
        if fields is None:
            raise LookupError(f'No Gmail email {message_id}')
        return fields, email.message_from_bytes(data, policy=email.policy.default)

    def snippet(self, message_id):
        """{id, from, subject, snippet} of one email, from its first bytes: what the inbox triage reads (src/ai/mail_triage.py)."""
        self.need(GMAIL)
        _, message = self._read(message_id, f'BODY.PEEK[]<0.{SNIPPET_BYTES}>')
        text = ' '.join(body_text(_payload(message)).split())
        return {'id': message_id, 'from': _header(message, 'from'), 'subject': _header(message, 'subject'), 'snippet': text[:200]}

    def message(self, message_id):
        """{id, from, to, cc, subject, date (ISO), body, labels} of one email, as Google.message gives it; the body is plain text, capped."""
        self.need(GMAIL)
        fields, message = self._read(message_id, 'BODY.PEEK[]')
        try:
            sent = parsedate_to_datetime(_header(message, 'date')).isoformat()
        except (TypeError, ValueError):
            sent = datetime.strptime(_text(fields.get('INTERNALDATE', b'')), '%d-%b-%Y %H:%M:%S %z').astimezone(timezone.utc).isoformat()
        payload = _payload(message)
        found = {'id': message_id, 'from': _header(message, 'from'), 'to': _header(message, 'to'), 'cc': _header(message, 'cc'),
                 'subject': _header(message, 'subject'), 'date': sent, 'body': body_text(payload)[:4000], 'labels': _labels(fields)}
        ics = calendar_text(payload)   # an emailed invitation: its start comes from the invitation itself, never the text
        start = invite_start(ics) if ics else None
        if start:
            found['invite_at'] = start
        return found

    def profile(self):
        """Signs in (a wrong app password raises GmailImapRefused) and names the account, as Gmail's API profile does."""
        self.need(GMAIL)
        self._conn()
        return {'emailAddress': self.address}

    def events(self, start, end, calendar='primary'):
        self.need(CALENDAR)
        return self.calendar.events(start, end, calendar)


def store(address, password):
    """Keep the address and app password in this computer's secret store, where credentials() reads them."""
    secret_store.put(KEYCHAIN['GMAIL_ADDRESS'], address, comment='Jobadabra: the Gmail address it reads (read-only)')
    secret_store.put(KEYCHAIN['GMAIL_APP_PASSWORD'], password, comment='Jobadabra: Gmail app password (read-only IMAP)')


def check(address, password, connect=None, save=False):
    """Sign in once with this address and app password: {"ok": True, "email"} or {"ok": False, "code", "said"}. `code` is what the app words:
    password (Gmail's AUTHENTICATIONFAILED: a wrong or revoked app password, or 2-Step Verification off), refused (another refusal; `said` is
    Gmail's own text), all-mail (no All Mail over IMAP), offline (no network), unreachable (Gmail did not answer). Never holds the password.
    save: after a sign-in that worked, both are kept (store); a failed one keeps nothing."""
    from .. import offline
    address, password = address.strip(), re.sub(r'\s+', '', password)
    reader = GmailImap(address, password, connect=connect)
    try:
        reader.profile()
        if save:
            store(address, password)
        return {'ok': True, 'email': address}
    except GmailImapRefused as error:
        said = str(error).split(': ', 1)[-1]
        return {'ok': False, 'code': 'password' if error.code == 'AUTHENTICATIONFAILED' else 'refused', 'said': said}
    except NoAllMail as error:
        return {'ok': False, 'code': 'all-mail', 'said': str(error)}
    except (OSError, imaplib.IMAP4.error) as error:
        return {'ok': False, 'code': 'offline' if offline.is_offline(error) else 'unreachable', 'said': type(error).__name__}
    finally:
        reader.close()


def main(argv=None, stdin=None, stdout=None):
    parser = argparse.ArgumentParser(prog='python -m src.sources.gmail_imap')
    parser.add_argument('command', choices=('check', 'forget', 'verify'))
    parser.add_argument('--save', action='store_true', help='check: keep the address and app password after a sign-in that worked')
    parser.add_argument('--from', dest='sender', default='', help="verify: sender domain or address, e.g. the employer's careers host")
    parser.add_argument('--to', default='', help='verify: the address the account was made with')
    parser.add_argument('--minutes', type=int, default=15, help='verify: only emails from the last N minutes')
    parser.add_argument('--wait', type=int, default=180, help='verify: keep checking for up to N seconds')
    args = parser.parse_args(argv)
    if args.command == 'verify':   # a sign-up's confirmation mail (desktop/lib/account-confirm.js), read by whoever reads Gmail here
        from .google import Google, wait_for_confirmation
        gmail = gmail_reader(Google.from_env())
        if not gmail:
            print('Gmail is not connected: Settings → Connections → Gmail.', file=sys.stderr)
            return 2
        found = wait_for_confirmation(gmail, args.sender, args.minutes, args.wait, to=args.to)
        print(json.dumps(found or {'error': 'no confirmation email yet'}), file=stdout or sys.stdout)
        return 0 if found else 1
    if args.command == 'forget':
        for service in KEYCHAIN.values():
            secret_store.delete(service)
        print(json.dumps({'ok': True}), file=stdout or sys.stdout)
        return 0
    given = json.loads((stdin or sys.stdin).read() or '{}')
    answer = check(str(given.get('address') or ''), str(given.get('password') or ''), save=args.save)
    print(json.dumps(answer), file=stdout or sys.stdout)
    return 0 if answer['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
