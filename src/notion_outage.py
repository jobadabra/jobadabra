"""Track Notion connectivity failures for one run and notify once per 24-hour outage streak."""
import json
import contextlib
import http.client
import socket
import ssl
import urllib.error
from datetime import datetime, timedelta, timezone

from .paths import DATA, write_whole

# Why (PR #4458): callers handle transport failures without catching unrelated errors.
TRANSPORT_ERRORS = (urllib.error.URLError, http.client.HTTPException, TimeoutError, ssl.SSLError, ConnectionError, socket.gaierror)

_unreachable = False
_status = None   # the 5xx Notion answered with, if any failure of this process was one


def state_path():
    """The small local outage clock, stored beside this install's rebuildable run data."""
    return DATA / 'notion-outage.json'


def is_unreachable(error):
    """True for a transport, TLS handshake or server-side 5xx failure; false for client refusals and application bugs."""
    if isinstance(error, urllib.error.HTTPError):
        return 500 <= error.code < 600
    return isinstance(error, TRANSPORT_ERRORS)


def mark(error):
    """Remember that this process saw Notion unreachable; the scheduled search records the streak after its own writes finish."""
    global _unreachable, _status
    if is_unreachable(error):
        _unreachable = True
        if isinstance(error, urllib.error.HTTPError):
            _status = error.code
    return _unreachable


def said(error=None):
    """The warning words for Notion out of reach: with "(HTTP 5xx)" when Notion answered, without when no answer came. `error` is
    the failure in hand; without one, what this process has seen. The app tells the two apart by it (desktop/lib/notion-dropout.js)."""
    code = _status if error is None else error.code if isinstance(error, urllib.error.HTTPError) else None
    return 'Notion could not be reached' + (f' (HTTP {code})' if code else '')


def answered():
    """Clear the process marker and saved outage streak after any successful Notion API response."""
    global _unreachable, _status
    _unreachable, _status = False, None
    with contextlib.suppress(OSError):
        state_path().unlink(missing_ok=True)


def seen():
    """Whether this process has encountered an unreachable Notion call."""
    return _unreachable


def reset_process():
    """Clear process-local connectivity before starting a search (used by the search entry point and its tests)."""
    global _unreachable, _status
    _unreachable, _status = False, None


def _read():
    try:
        state = json.loads(state_path().read_text(encoding='utf-8'))
        return state if isinstance(state, dict) else {}
    except (OSError, ValueError):
        return {}


def record(unreachable, now=None, sender=None):
    """Advance a scheduled search's outage streak and send one notice at 24 hours; return True only when delivery succeeds."""
    now = now or datetime.now(timezone.utc)
    state = _read()
    if not unreachable:
        state_path().unlink(missing_ok=True)
        return False
    since = state.get('since')
    if not since:
        state = {'since': now.isoformat(timespec='seconds'), 'sent': False}
    try:
        began = datetime.fromisoformat(state['since'])
    except (TypeError, ValueError):
        began, state = now, {'since': now.isoformat(timespec='seconds'), 'sent': False}
    # Why (owner's PR #27 brief, 2 Dec 2026): eight days of silent failures need one notice, without repeating it every four-hour run.
    if now - began < timedelta(hours=24) or state.get('sent') or sender is None:
        write_whole(state_path(), json.dumps(state))
        return False
    label = began.astimezone().strftime('%Y-%m-%d %H:%M %Z')
    result = sender(f"Your searches can't reach Notion since {label}; they run on your last saved profile.")
    if result is not None:
        state['sent'] = True
    write_whole(state_path(), json.dumps(state))
    return result is not None
