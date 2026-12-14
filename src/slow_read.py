"""One more try for a read that got no answer in time, and a name for who stayed silent, so a Gmail check can say "Gmail did not answer" and end normally.
Reads only: a write whose answer was lost may have been done, so it is never sent again here (src/notion/retry.py has the table for those).
Why (14 Dec 2026, Sentry JOB-PILOTTO-APP-5J): one slow read ended a whole Gmail check as a crashed run ("TimeoutError: The read operation timed out")."""
import json
import urllib.error


class NoAnswer(TimeoutError, urllib.error.URLError):
    """`who` (Gmail, Google, Notion) was asked twice and did not answer in time. Both bases, so a caller that catches TimeoutError, URLError or OSError keeps working."""

    def __init__(self, who):
        urllib.error.URLError.__init__(self, f'{who} did not answer')
        self.who = who

    def __str__(self):
        return str(self.reason)


def timed_out(error):
    """Whether `error` is a wait that ran out: urllib wraps one while connecting in a URLError; one while waiting for the answer is a bare TimeoutError."""
    return isinstance(error, TimeoutError) or isinstance(getattr(error, 'reason', None), TimeoutError)


def read(ask, who):
    """ask(), and once more when it got no answer in time; a second silence raises NoAnswer(who). Any other error passes as it is."""
    for last in (False, True):
        try:
            return ask()
        except (TimeoutError, urllib.error.URLError) as error:
            if not timed_out(error):
                raise
            if last:
                raise NoAnswer(who) from error
    return None


def load(opener, request, timeout, who):
    """The JSON answer of one read request, through `opener` (urllib's urlopen, or a test's)."""
    def ask():
        with opener(request, timeout=timeout) as response:
            return json.load(response)
    return read(ask, who)
