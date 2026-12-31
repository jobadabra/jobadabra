"""The central scout's feed checks leave job descriptions out while nothing in its index reads them (src/sources/ats.py without_descriptions)."""
import contextlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src import scout, scout_core, store as job_store
from src.sources import ats


class UnreadDescriptionTest(unittest.TestCase):
    def test_the_central_pass_reads_no_descriptions_while_no_skill_word_is_searched_in_them(self):
        # 30 Dec 2026: turning every description into text was most of the pass's CPU, and nothing in the index reads it while the skills list is empty.
        payload = {'jobs': [{'id': 1, 'title': 'Engineer', 'location': {'name': 'Zurich'}, 'absolute_url': 'u', 'content': '<p>Kubernetes</p>'}]}
        starter = [{'company': 'Co', 'ats': 'greenhouse', 'slug': 'co'}]
        read = []

        def fetch(system, slug):
            read.append(ats.fetch(system, slug)[0])
            return read[-1:]
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(ats, '_json', lambda url: payload), contextlib.redirect_stdout(io.StringIO()):
            with job_store.connect(Path(folder) / 'j.sqlite') as db:
                db.executescript(scout.TABLES)
                for words, carry, want in (([], True, ''), (['kubernetes'], True, 'Kubernetes'), ([], False, 'Kubernetes')):
                    with mock.patch.dict(scout_core._SEARCH, {'quality_stack_keywords': words}):
                        scout.build_index(db, starter, fetch, today='2026-10-20', carry=carry)
                    self.assertEqual(read[-1]['description'], want, (words, carry))
            self.assertEqual(ats.fetch('greenhouse', 'co')[0]['description'], 'Kubernetes')   # nothing stays switched off on this thread


if __name__ == '__main__':
    unittest.main()
