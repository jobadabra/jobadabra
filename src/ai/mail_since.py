"""A Gmail check that asks only for mail since a given moment: every search of the check is narrowed, nothing else changes."""
import re

OVERLAP_S = 600   # mail Gmail had not indexed yet at the last check; what it already read is in the seen list and is not opened again


class Since:
    """A mail reader whose searches ask for mail after `after` (epoch seconds) in place of their `newer_than:Nd`."""

    def __init__(self, reader, after):
        self._reader, self._after = reader, max(0, int(after) - OVERLAP_S)

    def search(self, query, limit=50):
        return self._reader.search(re.sub(r'\bnewer_than:\d+d\b', f'after:{self._after}', query), limit=limit)

    def __getattr__(self, name):
        return getattr(self._reader, name)
