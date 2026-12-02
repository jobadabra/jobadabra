"""Track Notion connectivity failures for one run and notify once per 24-hour outage streak."""
import json
import contextlib
import socket
import ssl
import urllib.error
from datetime import datetime, timedelta, timezone

from .paths import DATA, write_whole

_unreachable = False


def state_path():
    """The small local outage clock, stored beside this install's rebuildable run data."""
    return DATA / 'notion-outage.json'


def is_unreachable(error):
    """True for a transport, TLS handshake or server-side 5xx failure; false for client refusals and application bugs."""
    if isinstance(error, urllib.error.HTTPError):
        return 500 <= error.code < 600
    if isinstance(error, urllib.error.URLError):
        return True
    reason = error.reason if isinstance(error, urllib.error.URLError) and not isinstance(error, urllib.error.HTTPError) else error
    return isinstance(reason, (urllib.error.URLError, ssl.SSLError, socket.gaierror, ConnectionError, TimeoutError))


def mark(error):
    """Remember that this process saw Notion unreachable; the scheduled search records the streak after its own writes finish."""
    global _unreachable
    if is_unreachable(error):
        _unreachable = True
    return _unreachable


def answered():
    """Clear this process's failure marker after any successful Notion API response."""
    global _unreachable
    recovered = _unreachable
    _unreachable = False
    if recovered:
        with contextlib.suppress(OSError):
            state_path().unlink(missing_ok=True)


def seen():
    """Whether this process has encountered an unreachable Notion call."""
    return _unreachable


def reset_process():
    """Clear process-local connectivity before starting a search (used by the search entry point and its tests)."""
    global _unreachable
    _unreachable = False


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
