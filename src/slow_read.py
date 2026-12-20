"""One more try for a read that got no answer (too slow, or the connection dropped), and a name for who stayed silent, so a Gmail check can say "Gmail did not answer" and end normally.
Reads only: a write whose answer was lost may have been done, so it is never sent again here (src/notion/retry.py has the table for those).
Why (14 Dec 2026, Sentry JOB-PILOTTO-APP-5J): one slow read ended a whole Gmail check as a crashed run ("TimeoutError: The read operation timed out").
A dropped connection counts too since 15 Dec 2026: it ended a check the same way. A refused connection or no network keeps its original error."""
import errno
import http.client
import json
import time
import urllib.error


class NoAnswer(TimeoutError, urllib.error.URLError):
    """The read has no answer within its attempts or time. Both bases keep callers catching TimeoutError, URLError or OSError working."""

    def __init__(self, who):
        urllib.error.URLError.__init__(self, f'{who} did not answer')
        self.who = who

    def __str__(self):
        return str(self.reason)


# http.client's RemoteDisconnected is a ConnectionResetError; Windows says ConnectionAbortedError where others say reset or broken pipe.
SILENT = (TimeoutError, ConnectionResetError, ConnectionAbortedError, BrokenPipeError, http.client.IncompleteRead)
RESET = {errno.ECONNRESET, errno.ECONNABORTED, 10053, 10054}


def unanswered(error):
    """Whether `error` is a wait that ran out or a connection dropped before the answer: urllib wraps one while connecting or sending in a URLError; one while waiting for the answer is bare."""
    reason = error.reason if isinstance(error, urllib.error.URLError) else error
    return isinstance(reason, SILENT) or (
        isinstance(reason, OSError) and (reason.errno in RESET or getattr(reason, 'winerror', None) in RESET)
    )


def read(ask, who, *, pause=0, deadline=None):
    """Ask again after a silence if the pause fits before the optional monotonic deadline. Other errors pass through."""
    if deadline is not None and time.monotonic() >= deadline:
        raise NoAnswer(who)
    for last in (False, True):
        try:
            return ask()
        except (OSError, http.client.IncompleteRead) as error:
            if not unanswered(error):
                raise
            if last or (deadline is not None and time.monotonic() + pause >= deadline):
                raise NoAnswer(who) from error
            if pause:
                time.sleep(pause)
    return None


def load(opener, request, timeout, who):
    """The JSON answer of one read request, through `opener` (urllib's urlopen, or a test's)."""
    def ask():
        with opener(request, timeout=timeout) as response:
            return json.load(response)
    return read(ask, who)
