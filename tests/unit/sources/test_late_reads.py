"""Answers kept for the next search, one file each (src/sources/late_reads.py)."""
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from src.sources import late_reads

NOW = datetime(2026, 12, 14, 8, tzinfo=timezone.utc)


class LateReads(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.data = Path(tmp.name)
        patch = mock.patch('src.paths.DATA', self.data)
        patch.start()
        self.addCleanup(patch.stop)

    def test_an_answer_is_taken_once(self):
        late_reads.keep('employer', 'lever:a/b', [{'id': '1'}], now=NOW)
        self.assertIsNone(late_reads.take('board', 'lever:a/b', now=NOW), 'another kind')
        self.assertEqual(late_reads.take('employer', 'lever:a/b', now=NOW), [{'id': '1'}])
        self.assertIsNone(late_reads.take('employer', 'lever:a/b', now=NOW))

    def test_an_answer_lives_its_own_hours(self):
        late_reads.keep('employer', 'short', [], now=NOW)
        late_reads.keep('employer', 'long', {'same': True}, now=NOW, hours=26)
        later = NOW + timedelta(hours=10)
        self.assertIsNone(late_reads.take('employer', 'short', now=later))
        self.assertEqual(late_reads.take('employer', 'long', now=later), {'same': True})

    def test_an_expired_answer_does_not_count_as_waiting(self):
        late_reads.keep('employer', 'short', [], now=NOW)
        late_reads.keep('employer', 'long', {'same': True}, now=NOW, hours=26)
        for hours, waiting in ((5, ['short', 'long']), (7, ['long']), (27, [])):
            at = NOW + timedelta(hours=hours)
            self.assertEqual([key for key in ('short', 'long') if late_reads.has('employer', key, now=at)], waiting, f'{hours} h later')

    def test_prune_deletes_the_old_the_broken_and_the_old_shared_file(self):
        late_reads.keep('employer', 'old', [], now=NOW - timedelta(hours=7))
        late_reads.keep('employer', 'new', [], now=NOW)
        (self.data / late_reads.FOLDER / 'half.json.gz').write_bytes(b'\x1f\x8b\x08half')
        (self.data / late_reads.OLD_FILE).write_text(json.dumps({'employer': {}}))
        late_reads.prune(now=NOW)
        self.assertEqual(len(list((self.data / late_reads.FOLDER).iterdir())), 1)
        self.assertTrue(late_reads.has('employer', 'new', now=NOW))
        self.assertFalse((self.data / late_reads.OLD_FILE).exists())


if __name__ == '__main__':
    unittest.main()
