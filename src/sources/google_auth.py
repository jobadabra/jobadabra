"""The one-time Google browser sign-in (loopback redirect + PKCE): consent, token exchange, and the "connected" page the browser lands on.

The token answer's `scope` says what the user really allowed (the consent screen has unticked boxes); `authorize` returns it with
the refresh token so callers keep only what works and say what is missing (src/sources/google_scopes.py). Tests: tests/unit/sources/test_google_scopes.py."""
import base64
import hashlib
import http.client
import http.server
import json
import secrets
import threading
import urllib.parse
import urllib.request
import webbrowser
from typing import NamedTuple

from . import google_page, google_scopes as scopes

TOKEN_URL = 'https://oauth2.googleapis.com/token'
AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'


class SignIn(NamedTuple):
    refresh_token: str
    scopes: tuple   # the parts (gmail, calendar) the user allowed


def new_server():
    """A server on a free loopback port; `respond(params) -> html, or None when the request is not Google's answer` is set by wait_for_redirect.

    Why (a Mac tester with a Firefox-based browser, 11 Dec 2026): it used to serve exactly one connection, so a browser's empty speculative connection (or a
    favicon) took the only turn and Google's answer was never read: the browser hung and the app waited. Now each connection has its own thread."""
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            params = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).items()}
            with self.server.turn:   # the code is exchanged once, even when the browser asks twice
                page = None if self.server.answered.is_set() else self.server.respond(params)
                if page is None:
                    self.send_error(404)
                    return
                try:
                    self.send_response(200)
                    self.send_header('Content-Type', 'text/html; charset=utf-8')
                    self.send_header('Cache-Control', 'no-store')
                    self.end_headers()
                    self.wfile.write(page.encode())
                finally:
                    self.server.answered.set()   # after the page is written: the sign-in may end the process

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)   # its threads are daemons: an open empty connection never holds the process
    server.respond = lambda params: None
    server.turn, server.answered = threading.Lock(), threading.Event()
    return server


def wait_for_redirect(server, respond, timeout=300):
    """Serve until Google's redirect came (`respond` runs inside that request so the page can show what was granted) or `timeout` seconds passed."""
    server.respond = respond
    threading.Thread(target=server.serve_forever, kwargs={'poll_interval': 0.05}, daemon=True).start()
    server.answered.wait(timeout)
    with server.turn:   # an answer being exchanged at the time limit finishes first, so the page and the app say the same; a later one gets a 404
        server.answered.set()
    server.shutdown()


def exchange(client_id, client_secret, code, redirect, verifier):
    body = urllib.parse.urlencode({'code': code, 'client_id': client_id, 'client_secret': client_secret, 'redirect_uri': redirect,
                                   'grant_type': 'authorization_code', 'code_verifier': verifier}).encode()
    with urllib.request.urlopen(urllib.request.Request(TOKEN_URL, data=body), timeout=20) as response:
        return json.load(response)


def authorize(client_id, client_secret, open_browser=webbrowser.open, only=None, theme='', timeout=300):
    """Browser consent on this Mac. `only` (parts) asks for just those on a reconnect, keeping the earlier grants.
    Returns SignIn(refresh token, allowed parts); exits with a plain sentence when nothing was allowed."""
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
    state, outcome = secrets.token_urlsafe(16), {}
    server = new_server()
    redirect = f'http://127.0.0.1:{server.server_port}'
    query = {'client_id': client_id, 'redirect_uri': redirect, 'response_type': 'code', 'scope': ' '.join(scopes.request_scopes(only)),
             'access_type': 'offline', 'prompt': 'consent', 'state': state,
             'code_challenge': challenge, 'code_challenge_method': 'S256'}
    if only:
        query['include_granted_scopes'] = 'true'
    url = AUTH_URL + '?' + urllib.parse.urlencode(query)
    print(f'Opening Google sign-in. If no browser opens, visit:\n{url}\n')

    def respond(params):
        if params.get('state') != state or not ('code' in params or 'error' in params):
            return None   # not Google's answer to this sign-in: the wait goes on
        if 'code' not in params:
            outcome['error'] = params['error']
            return google_page.render(None, theme, failed=outcome['error'])
        try:
            tokens = exchange(client_id, client_secret, params['code'], redirect, verifier)
        except (OSError, http.client.HTTPException, ValueError) as error:   # a URLError and a bare read timeout are both OSError
            outcome['error'] = f'Google did not answer ({type(error).__name__})'
            return google_page.render(None, theme, failed=outcome['error'])
        outcome['tokens'], outcome['parts'] = tokens, scopes.parts_in(tokens.get('scope'))
        return google_page.render(outcome['parts'], theme)

    thread = threading.Thread(target=wait_for_redirect, args=(server, respond, timeout))
    thread.start()
    open_browser(url)
    thread.join()
    server.server_close()
    if 'tokens' not in outcome:
        raise SystemExit(f"Sign-in did not complete: {outcome.get('error', 'no answer within 5 minutes')}")
    if not outcome['parts']:
        raise SystemExit(scopes.say(()))
    if 'refresh_token' not in outcome['tokens']:
        raise SystemExit('Google returned no refresh token; remove Jobadabra at myaccount.google.com/permissions and retry.')
    return SignIn(outcome['tokens']['refresh_token'], outcome['parts'])
