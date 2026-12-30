"""Which failed Notion requests may be sent again: one table, statuses × kinds of request (Tracker._request in src/notion/client.py;
tests/unit/notion/test_notion_retry.py tests every cell).

- 429 (busy): Notion did nothing, so every request is sent again after the wait.
- 502/503/504 (briefly down): sent again as they always were (D7: Notion users see no change), except a new page with a Job URL, which is
  first looked up in its database and returned if Notion made it anyway (Job Tracker, Job Matches: never made twice).
- Cloudflare's 520/522/524 (the answer was lost; never retried before): a read, a query, a search, a property update or archive is sent
  again; a new page only after that Job URL lookup; appended blocks, a page with no Job URL and anything else fail as before.
- No answer in time, or the connection dropped (ask_again): a read is asked once more, then it is "Notion did not answer"; a write fails as before, it may have been done.
- The name api.notion.com did not resolve: nothing left this computer, so any request is sent once more after LOOKUP_PAUSE_S, once per outage.
9 Oct 2026: a 520 on POST pages stopped a Move to Notion (mac-e4 chose the 502-504 cells: keep today's retries, add the lookup).
"""
import socket

from .. import notion_outage, slow_read

BUSY = {429}
DOWN = {502, 503, 504}
EDGE = {520, 522, 524}
LOOKUP_PAUSE_S = 2
# LOOKUP: a new page with a Job URL is looked up first; with none, LOOKUP fails and LOOKUP_OR_RETRY sends it again as before.
RETRY, LOOKUP, LOOKUP_OR_RETRY, FAIL = 'retry', 'look up, else fail', 'look up, else retry', 'fail'
# Kinds of request: 'safe' (sending it twice changes nothing), 'create' (POST pages), 'append' (PATCH blocks/…/children), 'other'.
TABLE = {
    'busy': {'safe': RETRY, 'create': RETRY, 'append': RETRY, 'other': RETRY},
    'down': {'safe': RETRY, 'create': LOOKUP_OR_RETRY, 'append': RETRY, 'other': RETRY},
    'edge': {'safe': RETRY, 'create': LOOKUP, 'append': FAIL, 'other': FAIL},
}


def kind(method, path):
    if method in ('GET', 'DELETE'):
        return 'safe'
    if method == 'POST':
        return 'create' if path == 'pages' else 'safe' if path == 'search' or path.endswith('/query') else 'other'
    if method == 'PATCH':
        if path.startswith('blocks/') and path.endswith('/children'):
            return 'append'
        return 'safe' if path.startswith(('pages/', 'blocks/', 'databases/')) else 'other'
    return 'other'


def action(status, method, path):
    """RETRY, LOOKUP, LOOKUP_OR_RETRY or FAIL for a request Notion answered with `status`."""
    family = 'busy' if status in BUSY else 'down' if status in DOWN else 'edge' if status in EDGE else None
    return TABLE[family][kind(method, path)] if family else FAIL


def reads(method, path):
    """Whether the request only reads: a GET, a search or a query ('safe' also holds updates and archives)."""
    return method == 'GET' or (method == 'POST' and kind(method, path) == 'safe')


def ask_again(error, method, path, last=False, sleep=None):
    """For a request that failed without an HTTP answer: True to ask once more, False to raise it; a read that stayed silent raises slow_read.NoAnswer.
    While Notion is already unreachable in this run the wait is not doubled, so an outage costs one extra wait, not one per read.
    `sleep` (seconds) is the caller's pause, used before a request whose name did not resolve is sent again."""
    already = notion_outage.seen()
    notion_outage.mark(error)
    # Why (30 Dec 2026, Sentry APP-77 to 79): a lookup that fails for a moment skipped writes; unsent, so sending it again cannot make a copy.
    if isinstance(getattr(error, 'reason', error), socket.gaierror):
        if already or last or sleep is None:
            return False
        sleep(LOOKUP_PAUSE_S)
        return True
    if not (slow_read.unanswered(error) and reads(method, path)):
        return False
    if already or last:
        raise slow_read.NoAnswer('Notion') from error
    return True


def made_already(tracker, body):
    """For a new page whose answer was lost: the page if its database holds one with its Job URL, False if it holds none (safe to
    create), None when there is no key to check (not safe)."""
    database = ((body or {}).get('parent') or {}).get('database_id')
    url = (((body or {}).get('properties') or {}).get('Job URL') or {}).get('url')
    if not database or not url:
        return None
    found = tracker._query({'property': 'Job URL', 'url': {'equals': url}}, database)
    return found[0] if found else False
