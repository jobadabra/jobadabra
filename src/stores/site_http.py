"""The account's database over HTTPS, as the `site` of src/stores/server.py: POST /api/store/sync with this device's own token.

Contract: ~/Documents/jobadabra/ONE-DATABASE-API.md. The token goes only to https (or this computer, for a local test), and never along a redirect.
Guarded by tests/unit/stores/test_store_site_http.py.
"""
import http.client
import json
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

from .. import sign_of_life
from . import site_line
from .server import SignedOut, NotHere, StoreChanged

SITE = 'https://www.jobadabra.top'
BODY_MAX = 3 * 1024 * 1024   # the site refuses 4 MB; ops go in as many calls as it takes to stay under this
TIMEOUT = 30
FILE_TIMEOUT = 180   # a 10 MB piece on a slow line


class NoConsent(OSError):
    """403: the person has not said yes to keeping their data there, or took it back. Nothing is sent; what waits stays."""


class TooLarge(OSError):
    """413: the file is over the site's limit for one file."""


class Full(OSError):
    """507: the account has no room for it."""


WAITS, LONGEST_WAIT_S = 5, 60


class TooMany(OSError):
    """Asked more often than the site allows; `seconds`: when it may be asked again."""

    def __init__(self, seconds):
        super().__init__('the account answered 429')
        self.seconds = seconds


class Away(OSError):
    """No answer, or one that says "not just now": a dropped line, or our site being put up anew."""


class Slow(Away):
    """It hung until the time was up. Asked once more only: the app is paused while a move checks, and each try is minutes."""


class NoLine(Away):
    """No connection at all."""


AGAIN_S = (2, 5, 15, 30)   # a move's pauses before it asks again; every step has its id, so one asked twice is done once


class Gone(OSError):
    """404: the account holds no such thing."""


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _checked(site):
    parts = urllib.parse.urlsplit(site)
    if parts.scheme != 'https' and parts.hostname not in ('127.0.0.1', 'localhost'):
        raise ValueError('The account is reached over https only')
    return site.rstrip('/')


def _parts(ops):
    """The ops in order, cut where a body would pass BODY_MAX. One op alone always goes: the site judges it."""
    part, size = [], 0
    for op in ops:
        length = len(json.dumps(op, ensure_ascii=False).encode('utf-8'))
        if part and size + length > BODY_MAX:
            yield part
            part, size = [], 0
        part.append(op)
        size += length
    yield part


class HttpSite:
    """`token`: this device's credential (DT1.…). Every method raises SignedOut on 401, StoreChanged on 409 "store changed", NoConsent on 403,
    and OSError for the rest (offline, 429, 503, an answer that is not ours): the caller keeps its queue and asks again later."""

    def __init__(self, token, site=SITE, move='', patient=False):
        """`move`: the id of the move this run belongs to; while one fills or empties the account, the site takes nothing without it.
        `patient`: a move's run that has no such id yet (the way back reads long before it freezes the account): it waits as a move does."""
        self.token, self.site, self.move = token, _checked(site), {'move': move} if move else {}
        self.patient = bool(move) or patient
        self.opener = site_line.Line(urllib.request.build_opener(_NoRedirect()))

    def _post(self, path, body, content_type='application/json', once=False):
        """A move sends much at once: where the site says "too many" it waits as long as the site asks (up to a minute, its own count) and goes on, and one that is away for a moment is asked again
        after a growing pause. Everything else gives up and asks again later.
        `once`: never asked again (put_file, delete_file with `base`: a first asking that was done, only its answer lost, would make the second look like another computer's change)."""
        waits, pauses = (WAITS, list(AGAIN_S)) if self.patient and not once else (0, [])
        while True:
            try:
                return self._posted(path, body, content_type, once)
            except TooMany as error:
                if not waits or not 0 <= error.seconds <= LONGEST_WAIT_S:   # longer: the day's count is used up
                    raise
                waits -= 1
                time.sleep(error.seconds + 1)
            except Away as error:
                if not pauses:
                    raise
                time.sleep(pauses.pop(0))
                if isinstance(error, Slow):
                    pauses = []

    def _posted(self, path, body, content_type, once=False):
        request = urllib.request.Request(self.site + path, data=body, method='POST', headers={
            'authorization': f'Bearer {self.token}', 'content-type': content_type, 'user-agent': 'Jobadabra'})
        request.once = once
        try:
            with self.opener.open(request, timeout=FILE_TIMEOUT if path == '/api/store/file' else TIMEOUT) as answer:
                got = answer.read()
            sign_of_life.answered()
            return got
        except urllib.error.HTTPError as error:
            if error.code == 401:
                raise SignedOut('signed out') from None
            if error.code == 403:
                raise NoConsent('no consent') from None
            if error.code == 429:
                asked = error.headers.get('retry-after') or ''
                raise TooMany(int(asked) if asked.isdigit() else LONGEST_WAIT_S) from None
            if error.code == 413:
                raise TooLarge('too large') from None
            if error.code == 507:
                raise Full('full') from None
            if error.code == 409:
                said = _error_of(error)
                if said == 'store changed':
                    raise StoreChanged('store changed') from None
                if said == 'not here':
                    raise NotHere('not here') from None
            if error.code == 404:
                raise Gone('the account answered 404') from None
            raise (Away if error.code >= 500 else OSError)(f'the account answered {error.code}') from None
        except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.HTTPException) as error:
            slow = isinstance(getattr(error, 'reason', error), TimeoutError)
            raise (Slow if slow else NoLine)(f'the account did not answer ({type(error).__name__})') from None

    def sync(self, ops, since, store):
        """-> {store, results, changes, rev, more}. Many ops may take several calls; the results are all of theirs, the changes the last call's."""
        results = []
        for part in _parts(ops):
            body = {'ops': part, 'since': since, **({'store': store} if store else {}), **self.move}
            try:
                got = json.loads(self._post('/api/store/sync', json.dumps(body, ensure_ascii=False).encode('utf-8')))
                results += got['results']
                got = {name: got[name] for name in ('store', 'changes', 'rev', 'more')}
            except (ValueError, KeyError, TypeError):
                raise OSError('the answer was not the account\'s') from None   # a proxy's page with a 200
            store = got['store']
        return {**got, 'results': results}

    def put_file(self, app, name, data, store, base=None):
        """Keeps a file under (app, name), replacing what is there."""
        boundary = uuid.uuid4().hex
        fields = {'app': app, 'name': name, **({'store': store} if store else {}), **({} if base is None else {'base': base}), **self.move}
        parts = [f'--{boundary}\r\ncontent-disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode('utf-8') for key, value in fields.items()]
        head = f'--{boundary}\r\ncontent-disposition: form-data; name="file"; filename="f"\r\ncontent-type: application/octet-stream\r\n\r\n'.encode()
        self._post('/api/store/file', b''.join(parts) + head + data + f'\r\n--{boundary}--\r\n'.encode(), f'multipart/form-data; boundary={boundary}', once=base is not None)

    def _file(self, action, file_id, store, base=None):
        body = {'action': action, 'id': file_id, **({'store': store} if store else {}), **({} if base is None else {'base': base}), **self.move}
        return self._post('/api/store/file', json.dumps(body).encode('utf-8'), once=base is not None)

    def get_file(self, file_id, store):
        return self._file('get', file_id, store)

    def delete_file(self, file_id, store, base=None):
        try:
            self._file('delete', file_id, store, base)
        except Gone:   # a delete whose first answer was lost, asked again
            pass


def _error_of(error):
    try:
        return json.loads(error.read()).get('error')
    except (ValueError, AttributeError, OSError):
        return None
