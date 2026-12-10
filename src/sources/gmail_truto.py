"""Gmail read through Truto's CASA-verified Google app: the same search / message / snippet / profile as src/sources/google.py.

Why (owner, 10 Dec 2026: "Truto for good"): reading Gmail through our own Google app needs gmail.readonly, a restricted scope with a yearly
paid security assessment; Truto's Google app has passed it already. Plan: docs/superpowers/plans/2026-12-10-gmail-truto.md.
- No Truto key here: this computer keeps a random tenant id (`jobadabra.gmail.truto-tenant`, the credential: never in a log, the store or
  Notion) and the connected account's id. Every read goes to the site's relay (POST /api/gmail/read, api/gmail-truto.js in jobadabra-web),
  which holds the Truto key, checks the account belongs to this tenant and hands Truto's answer back, keeping nothing: a Truto session token
  cannot read /unified/* (owner, 11 Dec 2026, asked via AskUserQuestion: "Worker relays (Recommended)").
- Each email is fetched once per reader: snippet() then message() of the same id costs one Truto call (Truto bills per call).
- Search: Gmail's own search words, passed to Gmail untouched through Truto's `remote_query[q]`, so src/ai/mail_read.py's queries work.
- Ids: meant to be Gmail's own message ids, so an email logged before (Google sign-in or IMAP) is never logged twice. Unverified: the
  plan's probe point 3 checks them, and gmail_route.GMAIL_THROUGH_TRUTO stays off until it passes.
- What the docs leave open (the plan's probe settles it) lives in one place each: `_rows`, `_address`, `_body`, `_labels`.

Usage (the app's Settings → Gmail):
  python -m src.sources.gmail_truto tenant    # {"tenant"}: this computer's tenant id, made once
  python -m src.sources.gmail_truto save      # {"account"} as JSON on stdin: keeps the account id the connect page handed back
  python -m src.sources.gmail_truto check     # one read of the account's address: {"ok": true, "email"} or {"ok": false, "code", "said"}
  python -m src.sources.gmail_truto forget    # removes both items (Settings → Gmail → Disconnect)"""
import argparse
import html
import json
import os
import re
import secrets
import sys
import urllib.error
import urllib.parse
import urllib.request

from .. import secret_store
from .ats import USER_AGENT
from .google_scopes import CALENDAR, GMAIL, MissingScope

SITE = 'https://www.jobadabra.top'
KEYCHAIN = {'tenant': 'jobadabra.gmail.truto-tenant', 'account': 'jobadabra.gmail.truto-account'}
EMAILS = 'emails'
PAGE = 50
KEPT = 200   # emails kept in one reader, so snippet() then message() of one id is one call
TIMEOUT = 30


class TrutoRefused(RuntimeError):
    """Truto or the site said no (`code`: site = the relay is not set up or did not answer, account = the Gmail connection is gone, http = another answer)."""

    def __init__(self, code, said):
        self.code, self.said = code, said
        super().__init__(f'Gmail through Truto: {said}')


def _fetch(method, url, headers=None, body=None):
    """(status, parsed JSON) of one HTTP call; the one place this module touches the network (tests pass their own)."""
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(url, data=data, method=method, headers={'Content-Type': 'application/json', 'User-Agent': USER_AGENT, **(headers or {})})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            return response.status, json.loads(response.read() or b'{}')
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read() or b'{}')
        except ValueError:
            return error.code, {}


def credentials():
    """(tenant, account) when Gmail is connected through Truto on this computer, else None."""
    tenant, account = secret_store.get(KEYCHAIN['tenant']), secret_store.get(KEYCHAIN['account'])
    return (tenant, account) if tenant and account else None


def tenant():
    """This computer's tenant id, made once (43 random URL-safe characters: the site refuses a shorter one)."""
    found = secret_store.get(KEYCHAIN['tenant'])
    if not found:
        found = secrets.token_urlsafe(32)
        secret_store.put(KEYCHAIN['tenant'], found, comment='Jobadabra: the Gmail connection through Truto (read-only)')
    return found


def save(account):
    """Keep the connected account's Truto id (from the connect page's hand-off) in this computer's secret store; a refused write raises."""
    secret_store.put(KEYCHAIN['account'], account, comment='Jobadabra: the connected Gmail account at Truto (read-only)')


def forget():
    """Remove the tenant id and the account id from this computer's secret store; missing items are fine. Local only: the connection at
    Truto (and its Google grant) is removed first with the tenant's session token (plan 4/5: DELETE /integrated-account/{id})."""
    for service in KEYCHAIN.values():
        secret_store.delete(service)


def _text(value):
    return value if isinstance(value, str) else ''


def _address(value):
    """One unified address ({email, name}) or a list of them, as a header line ("Ada <ada@x.ch>, ...")."""
    items = value if isinstance(value, list) else [value] if value else []
    parts = []
    for item in items:
        if isinstance(item, dict):
            email, name = _text(item.get('email')), _text(item.get('name'))
            parts.append(f'{name} <{email}>' if name and email else email or name)
        elif isinstance(item, str):
            parts.append(item)
    return ', '.join(part for part in parts if part)


def _body(found):
    """The email as plain text: Truto's unified `content` ({type: plain_text|html, value}), tags removed from HTML."""
    content = found.get('content') or {}
    value = _text(content.get('value'))
    if content.get('type') == 'html':
        value = re.sub(r'(?is)<(script|style).*?</\1>', ' ', value)
        value = re.sub(r'(?i)<br\s*/?>|</p>|</div>|</li>', '\n', value)
        value = re.sub(r'[ \t\xa0]+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', value)))
    return value.strip()


def _labels(found):
    """Gmail's own label ids ('INBOX', 'SENT', ...) from the raw Gmail answer Truto keeps beside the unified one."""
    raw = found.get('remote_data') or {}
    labels = raw.get('labelIds') if isinstance(raw, dict) else None
    return [label for label in labels if isinstance(label, str)] if isinstance(labels, list) else []


def _rows(answer):
    return [row for row in answer.get('result') or [] if isinstance(row, dict) and row.get('id')]


class GmailTruto:
    """Gmail through Truto, plus Calendar through the Google sign-in when there is one (as GmailImap)."""

    def __init__(self, tenant_id, account, calendar=None, fetch=_fetch, site=None):
        self._tenant, self.account, self.calendar = tenant_id, account, calendar
        self._call = fetch
        self.site = (site or os.environ.get('JOBADABRA_SITE_URL') or SITE).rstrip('/')
        self._kept = {}

    def __repr__(self):   # never the tenant
        return f'GmailTruto({self.account!r})'

    @classmethod
    def from_env(cls, calendar=None):
        from ..features import disabled
        if disabled('mail'):  # JOBADABRA_DISABLE=mail
            return None
        found = credentials()
        return cls(*found, calendar=calendar) if found else None

    @property
    def scopes(self):
        google = self.calendar
        allowed = google is not None and (getattr(google, 'scopes', None) is None or CALENDAR in google.scopes)
        return (GMAIL, CALENDAR) if allowed else (GMAIL,)

    @property
    def reads_calendar(self):
        return self.calendar is not None

    def need(self, part):
        if part not in self.scopes:
            raise MissingScope(part)

    # ---------- Truto ----------

    def _get(self, path, **params):
        """Truto's answer to GET /unified/emails/<path>, through the site's relay for this tenant's own account."""
        status, answer = self._call('POST', f'{self.site}/api/gmail/read',
                                    body={'tenant': self._tenant, 'account': self.account, 'path': path, 'params': params})
        said = str(answer.get('message') or answer.get('error') or f'the site answered {status}')
        if status in (401, 403, 404) and 'integrated' in json.dumps(answer).lower():
            raise TrutoRefused('account', 'the Gmail connection is gone: connect Gmail again in Settings')
        if status in (502, 503):
            raise TrutoRefused('site', said)
        if status != 200:
            raise TrutoRefused('http', said)
        return answer

    # ---------- what the mail check reads ----------

    def search(self, query, limit=50):
        """Message ids (Gmail's own) matching a Gmail search, newest first."""
        self.need(GMAIL)
        found, cursor = [], None
        while len(found) < limit:
            params = {'remote_query[q]': query, 'limit': min(PAGE, limit - len(found))}
            if cursor:
                params['next_cursor'] = cursor
            answer = self._get(EMAILS, **params)
            found += [row['id'] for row in _rows(answer)]
            cursor = answer.get('next_cursor')
            if not cursor:
                break
        return found[:limit]

    def _one(self, message_id):
        if message_id not in self._kept:
            if len(self._kept) >= KEPT:
                self._kept.clear()
            self._kept[message_id] = self._get(f'{EMAILS}/{urllib.parse.quote(str(message_id), safe="")}')
        return self._kept[message_id]

    def snippet(self, message_id):
        """{id, from, subject, snippet}: Gmail's own snippet when Truto passes it on, else the start of the body."""
        self.need(GMAIL)
        found = self._one(message_id)
        raw = found.get('remote_data') if isinstance(found.get('remote_data'), dict) else {}
        text = ' '.join((_text(raw.get('snippet')) or _body(found)).split())
        return {'id': message_id, 'from': _address(found.get('from')), 'subject': _text(found.get('subject')), 'snippet': html.unescape(text)[:200]}

    def message(self, message_id):
        """{id, from, to, cc, subject, date (ISO), body, labels} of one email, as Google.message gives it; the body is plain text, capped."""
        self.need(GMAIL)
        found = self._one(message_id)
        return {'id': message_id, 'from': _address(found.get('from')), 'to': _address(found.get('to')), 'cc': _address(found.get('cc')),
                'subject': _text(found.get('subject')), 'date': _text(found.get('sent_at') or found.get('created_at')),
                'body': _body(found)[:4000], 'labels': _labels(found)}

    def profile(self):
        """The account's address, as Gmail's API profile names it (raises TrutoRefused when the connection is gone)."""
        self.need(GMAIL)
        for user in _rows(self._get('users')):
            emails = [item for item in user.get('emails') or [] if isinstance(item, dict) and item.get('email')]
            primary = next((item for item in emails if item.get('is_primary')), emails[0] if emails else None)
            if primary:
                return {'emailAddress': primary['email']}
        return {'emailAddress': ''}

    def events(self, start, end, calendar='primary'):
        self.need(CALENDAR)
        return self.calendar.events(start, end, calendar)


def check(reader=None):
    """One read of the connected account's address: {"ok": True, "email"} or {"ok": False, "code", "said"}."""
    reader = reader or GmailTruto.from_env()
    if reader is None:
        return {'ok': False, 'code': 'not-connected', 'said': ''}
    try:
        return {'ok': True, 'email': reader.profile()['emailAddress']}
    except TrutoRefused as refused:
        return {'ok': False, 'code': refused.code, 'said': refused.said}
    except (OSError, ValueError) as error:
        return {'ok': False, 'code': 'offline', 'said': str(error)[:200]}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('action', choices=('tenant', 'save', 'check', 'forget'))
    action = parser.parse_args(argv).action
    if action == 'tenant':
        print(json.dumps({'tenant': tenant()}))
    elif action == 'save':
        account = str(json.load(sys.stdin).get('account') or '')
        if not re.fullmatch(r'[\w.:-]{1,200}', account):
            print(json.dumps({'ok': False, 'code': 'account', 'said': 'no account id'}))
            return 1
        save(account)
        print(json.dumps({'ok': True}))
    elif action == 'check':
        print(json.dumps(check()))
    else:
        forget()
        print(json.dumps({'ok': True}))
    return 0


if __name__ == '__main__':
    sys.exit(main())
