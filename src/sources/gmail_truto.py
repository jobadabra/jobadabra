"""Gmail read through Truto's CASA-verified Google app: the same search / message / snippet / profile as src/sources/google.py.

Why (owner, 10 Dec 2026: "Truto for good"): reading Gmail through our own Google app needs gmail.readonly, a restricted scope with a yearly
paid security assessment; Truto's Google app has passed it already. Plan: docs/superpowers/plans/2026-12-10-gmail-truto.md.
- No Truto key here: this computer keeps a random tenant id (`jobadabra.gmail.truto-tenant`, the credential: never in a log, the store or
  Notion) and the connected account's id. Every read goes to the site's relay (POST /api/gmail/read, api/gmail-truto.js in jobadabra-web),
  which holds the Truto key, checks the account belongs to this tenant and hands Truto's answer back, keeping nothing: a Truto session token
  cannot read /unified/* (owner, 11 Dec 2026, asked via AskUserQuestion: "Worker relays (Recommended)").
- Each email is fetched once per reader: snippet() then message() of the same id costs one Truto call (Truto bills per call).
- Truto's Proxy API, not its Unified one: Unified is a Pro add-on ($499/month after the trial), Proxy is on every plan (Truto's billing
  page, 11 Dec 2026). Proxy hands back Gmail's own API answer, so google.gmail_email reads it unchanged and the ids are Gmail's own
  (an email logged before through Google or IMAP is never logged twice). Probed on the owner's mailbox, 11 Dec 2026: `q` reaches Gmail,
  16-hex ids, `next_cursor` pages without repeats, `format=full` gives payload, labelIds and snippet.

Usage (the app's Settings → Gmail):
  python -m src.sources.gmail_truto tenant    # {"tenant"}: this computer's tenant id, made once
  python -m src.sources.gmail_truto save      # {"account"} as JSON on stdin: keeps the account id the connect page handed back, reads
                                              # its address once and keeps it: {"ok": true, "email"} or {"ok": false, "code", "said"}
  python -m src.sources.gmail_truto check     # one read of the account's address: {"ok": true, "email"} or {"ok": false, "code", "said"}
  python -m src.sources.gmail_truto test      # Settings → Gmail → Test: check, then one page of the last 7 days' mail: {"ok", "email", "recent", "more"}
  python -m src.sources.gmail_truto forget    # removes the connection at Truto, then the items here (Settings → Gmail → Disconnect)"""
import argparse
import html
import json
import time
import os
import re
import secrets
import sys
import urllib.error
import urllib.parse
import urllib.request

from .. import secret_store, slow_read
from .ats import USER_AGENT
from .google import gmail_email
from .google_scopes import CALENDAR, GMAIL, MissingScope

SITE = 'https://www.jobadabra.top'
KEYCHAIN = {'tenant': 'jobadabra.gmail.truto-tenant', 'account': 'jobadabra.gmail.truto-account', 'email': 'jobadabra.gmail.truto-email'}
TRUTO = 'https://api.truto.one'
EMAILS = 'messages'
PAGE = 50
KEPT = 200   # emails kept in one reader, so snippet() then message() of one id is one call
TIMEOUT = 30
RETRY_PAUSE = 1   # seconds between the two attempts


class TrutoRefused(RuntimeError):
    """Truto or the site said no (`code`: site = the relay is not set up or did not answer, account = the Gmail connection is gone, http = another answer)."""

    def __init__(self, code, said):
        self.code, self.said = code, said
        super().__init__(f'Gmail through Truto: {said}')


def _fetch(method, url, headers=None, body=None, *, timeout=TIMEOUT):
    """(status, parsed JSON) of one HTTP call; the one place this module touches the network (tests pass their own)."""
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(url, data=data, method=method, headers={'Content-Type': 'application/json', 'User-Agent': USER_AGENT, **(headers or {})})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, json.loads(response.read() or b'{}')
    except urllib.error.HTTPError as error:
        try:
            return error.code, json.loads(error.read() or b'{}')
        except ValueError:
            return error.code, {}


ENV = {'tenant': 'GMAIL_TRUTO_TENANT', 'account': 'GMAIL_TRUTO_ACCOUNT'}   # Always on: the person's GitHub repo's secrets (the app sends them, plan 6/6)


def credentials():
    """(tenant, account) from the environment (Always on) or this computer's secret store when Gmail is connected through Truto, else None."""
    tenant, account = (os.getenv(ENV[key]) or secret_store.get(KEYCHAIN[key]) for key in ('tenant', 'account'))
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


def _site():
    return (os.environ.get('JOBADABRA_SITE_URL') or SITE).rstrip('/')


def revoke(fetch=_fetch):
    """Remove this computer's Gmail connection at Truto, which also asks Google to end the grant (Truto docs, uninstalling): with a
    15-minute session token for this tenant from the site (`DELETE /integrated-account/{id}` is on its list), never the Truto key.
    -> True when Truto removed it or it was already gone, else why not: 'site' (the site or Truto did not answer, or answered 5xx) or 'refused'
    (a 401/403: Truto or the site said no, e.g. "Delete connections" off in the environment's Connections widget, 11 Dec 2026)."""
    found = credentials()
    if not found:
        return True
    tenant_id, account = found
    try:   # offline or a DNS failure (URLError is an OSError) is "not reached", like a 5xx: Disconnect says so and keeps the items
        status, answer = fetch('POST', f'{_site()}/api/gmail/session', body={'tenant': tenant_id})
        if status != 200 or not answer.get('token'):
            return 'refused' if status in (401, 403) else 'site'
        status, _ = fetch('DELETE', f'{os.environ.get("JOBADABRA_TRUTO_URL") or TRUTO}/integrated-account/{urllib.parse.quote(account, safe="")}',
                          headers={'Authorization': f'Bearer {answer["token"]}'})
    except OSError:
        return 'site'
    return True if status in (200, 204, 404) else 'refused' if status in (401, 403) else 'site'


def forget(fetch=_fetch):
    """Disconnect: the connection at Truto first, then the items in this computer's secret store (missing items are fine). -> True, or revoke's
    code ('site' or 'refused') with nothing removed here, so Disconnect never says done while Truto still reads the mail."""
    removed = revoke(fetch)
    if removed is not True:
        return removed
    for service in KEYCHAIN.values():
        secret_store.delete(service)
    return True


class GmailTruto:
    """Gmail through Truto, plus Calendar through the Google sign-in when there is one (as GmailImap)."""

    def __init__(self, tenant_id, account, calendar=None, fetch=_fetch, site=None):
        self._tenant, self.account, self.calendar = tenant_id, account, calendar
        self._call = fetch
        self.site = (site or _site()).rstrip('/')
        self._kept = {}

    read_deadline = float('inf')   # the desktop check supplies its remaining time; standalone readers have only the request budget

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

    def _read_relay(self, route, body, headers=None):
        """Read-only relay POST. A gateway that lost its upstream answer is the same as a dropped socket."""
        # Why (20 Dec 2026, CI on #4986): the pause needs its own share, or a full first timeout can use up the window for the retry.
        deadline = min(time.monotonic() + 2 * TIMEOUT + RETRY_PAUSE, self.read_deadline)

        def ask():
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise slow_read.NoAnswer('Gmail')
            kwargs = {'body': body, **({'headers': headers} if headers else {})}
            if self._call is _fetch:
                kwargs['timeout'] = min(TIMEOUT, remaining)
            status, answer = self._call('POST', f'{self.site}{route}', **kwargs)
            if status in (502, 504):
                raise TimeoutError(f'Gmail relay HTTP {status}')
            return status, answer

        return slow_read.read(ask, 'Gmail', pause=RETRY_PAUSE, deadline=deadline)

    def _get(self, path, **params):
        """Truto's answer to GET /unified/emails/<path>, through the site's relay for this tenant's own account."""
        status, answer = self._read_relay('/api/gmail/read', {'tenant': self._tenant, 'account': self.account, 'path': path, 'params': params})
        said = str(answer.get('message') or answer.get('error') or f'the site answered {status}')
        if status in (401, 403, 404) and 'integrated' in json.dumps(answer).lower():
            raise TrutoRefused('account', 'the Gmail connection is gone: connect Gmail again in Settings')
        if status == 503:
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
            params = {'q': query, 'limit': min(PAGE, limit - len(found))}
            if cursor:
                params['next_cursor'] = cursor
            answer = self._get(EMAILS, **params)
            found += [row['id'] for row in answer.get('result') or [] if isinstance(row, dict) and row.get('id')]
            cursor = answer.get('next_cursor')
            if not cursor:
                break
        return found[:limit]

    def _one(self, message_id):
        """Gmail's own answer for one email (format=full), fetched once per reader."""
        if message_id not in self._kept:
            if len(self._kept) >= KEPT:
                self._kept.clear()
            self._kept[message_id] = self._get(f'{EMAILS}/{urllib.parse.quote(str(message_id), safe="")}', format='full')
        return self._kept[message_id]

    def snippet(self, message_id):
        """{id, from, subject, snippet}, as Google.snippet gives it."""
        self.need(GMAIL)
        data = self._one(message_id)
        headers = {h['name'].lower(): h['value'] for h in (data.get('payload') or {}).get('headers', [])}
        return {'id': data.get('id', message_id), 'from': headers.get('from', ''), 'subject': headers.get('subject', ''),
                'snippet': html.unescape(data.get('snippet', ''))}

    def message(self, message_id):
        """{id, from, to, cc, subject, date (ISO), body, labels[, invite_at]}, as Google.message gives it."""
        self.need(GMAIL)
        quoted = urllib.parse.quote(str(message_id), safe='')
        return gmail_email(self._one(message_id), lambda attachment: self._get(f'{EMAILS}/{quoted}/attachments/{attachment}'))

    def profile(self):
        """The account's address, as Gmail's API profile names it (raises TrutoRefused when the connection is gone)."""
        self.need(GMAIL)
        return {'emailAddress': self._get('profile').get('email') or ''}

    def events(self, start, end, calendar='primary'):
        self.need(CALENDAR)
        return self.calendar.events(start, end, calendar)



class GmailHosted(GmailTruto):
    """The same reads from the cloud run (Gmail on Always on, owner 15 Dec 2026: "Build it as designed"; spec docs/superpowers/specs/2026-12-15-always-on-gmail-design.md):
    through the site's POST /api/hosted/gmail/read with the run's token, which opens the person's sealed connection itself; this container never holds the tenant.
    Gmail only (no Calendar)."""

    def __init__(self, site, run_token, fetch=_fetch):
        super().__init__('', '', calendar=None, fetch=fetch, site=site)
        self._token = run_token

    def __repr__(self):   # never the run token
        return 'GmailHosted()'

    def _get(self, path, **params):
        try:
            status, answer = self._read_relay('/api/hosted/gmail/read', {'path': path, 'params': params},
                                              headers={'Authorization': f'Bearer {self._token}'})
        except slow_read.NoAnswer as error:
            # The hosted command handles a relay outage as a deferred check.
            raise TrutoRefused('site', str(error)) from error
        if status == 404 and answer.get('off'):
            raise TrutoRefused('off', 'Gmail is not read on our servers for this person (switched off)')
        if status == 409 and answer.get('reconnect'):   # the site's kept connection could not be read: it deleted it; the Mac's next hand-over brings it back
            raise TrutoRefused('reconnect', 'the Gmail connection kept on our servers could not be read')
        if status in (401, 403, 404) and 'integrated' in json.dumps(answer).lower():
            raise TrutoRefused('account', 'the Gmail connection is gone: connect Gmail again in Settings')
        if status != 200:
            raise TrutoRefused('site' if status == 503 else 'http', str(answer.get('error') or f'the site answered {status}'))
        return answer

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
        code = 'site' if isinstance(error, slow_read.NoAnswer) else 'offline'
        return {'ok': False, 'code': code, 'said': str(error)[:200]}


def test(reader=None):
    """Settings → Gmail → Test (owner, 12 Dec 2026: "can we have a test button?"): the address, then one page of the last 7 days' mail, so the
    mail itself is proven readable, not only the sign-in. -> {"ok": True, "email", "recent", "more"} (recent stops at PAGE; more: there is
    mail past it, read from one extra row) or check's failure."""
    reader = reader or GmailTruto.from_env()
    found = check(reader) if reader is not None else {'ok': False, 'code': 'not-connected', 'said': ''}
    if not found['ok']:
        return found
    try:
        recent = reader.search('newer_than:7d', limit=PAGE + 1)
        return {**found, 'recent': min(len(recent), PAGE), 'more': len(recent) > PAGE}
    except TrutoRefused as refused:
        return {'ok': False, 'code': refused.code, 'said': refused.said}
    except (OSError, ValueError) as error:
        code = 'site' if isinstance(error, slow_read.NoAnswer) else 'offline'
        return {'ok': False, 'code': code, 'said': str(error)[:200]}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('action', choices=('tenant', 'save', 'check', 'test', 'forget'))
    action = parser.parse_args(argv).action
    if action == 'tenant':
        print(json.dumps({'tenant': tenant()}))
    elif action == 'save':
        account = str(json.load(sys.stdin).get('account') or '')
        if not re.fullmatch(r'[\w.:-]{1,200}', account):
            print(json.dumps({'ok': False, 'code': 'account', 'said': 'no account id'}))
            return 1
        save(account)
        found = check()   # one read of the address through the relay: the connection works end to end
        if found['ok']:
            secret_store.put(KEYCHAIN['email'], found['email'], comment='Jobadabra: the connected Gmail address (read-only)')
        print(json.dumps(found))
    elif action == 'check':
        print(json.dumps(check()))
    elif action == 'test':
        print(json.dumps(test()))
    else:
        done = forget()
        said = {'site': 'Truto could not be reached to remove the access', 'refused': 'Truto refused to remove the access'}
        print(json.dumps({'ok': True} if done is True else {'ok': False, 'code': done, 'said': said[done]}))
    return 0


if __name__ == '__main__':
    sys.exit(main())
