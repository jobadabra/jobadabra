"""The queue's steps say a stopped AI in the line the window reads (src/press/after_search.py), never as a class name.
Why (31 Dec 2026, Sentry APP-7F): "were not checked (CliLimitError)" and no card, so a person whose Claude Code was not found never heard."""
import sqlite3
import unittest
from types import SimpleNamespace
from unittest import mock

from src.ai.providers.cli_base import CliLimitError
from src.press import after_search
from src.sources import describe, feeds, places_later, waiting_jobs


class AStoppedAiIsSaid(unittest.TestCase):
    def test_in_the_line_the_window_reads_and_in_the_warning(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        missing = CliLimitError('Claude Code was not found on this computer', final=True, stopped='Claude Code is not installed', why='missing')
        said = []
        with mock.patch.object(waiting_jobs, 'count', return_value=2), mock.patch.object(waiting_jobs, 'judge', side_effect=missing), \
                mock.patch.object(places_later, 'ask'), mock.patch.object(describe, 'backfill', return_value=''), mock.patch.object(feeds, 'database', return_value=db):
            after_search.run(SimpleNamespace(db=':memory:'), db, {}, out=said.append)
        self.assertIn('AI stopped: Claude Code is not installed', said)
        self.assertIn('Warning: the jobs your last search had no time for were not checked (Claude Code is not installed); they wait for the next queue', said)


if __name__ == '__main__':
    unittest.main()
