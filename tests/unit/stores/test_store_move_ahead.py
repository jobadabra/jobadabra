"""Reading ahead of the move (src/stores/move_ahead.py): nothing is written anywhere, and the move's result is the same with it and without."""
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

from src.stores import base, move, move_ahead, move_known, sqlite
from tests import notion_stand_in
from tests.unit.stores import test_store_notion
from tests.unit.stores.test_store_move_notion import URL, fill


def said(text):
    return {'type': 'paragraph', 'paragraph': {'rich_text': [{'type': 'text', 'text': {'content': text}}]}}


class MoveAheadTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        notion_stand_in.start(cls)

    @classmethod
    def tearDownClass(cls):
        notion_stand_in.stop(cls)

    def setUp(self):
        self.notion = test_store_notion.NotionStoreTests.make(self)
        fill(self.notion)
        self.run = self.notion.agent_runs.add({'url': URL, 'ats': 'Greenhouse', 'outcome': 'Ready'})['id']
        self.write(self.run, said('Salary left'))
        self.cron = self.notion.cron_runs.begin('Daily search', 'this Mac')['id']
        self.write(self.cron, said('Two boards did not answer'))
        self.folder = self.temporary()
        margin = mock.patch.object(move_known, 'MARGIN_S', -3600)   # the stand-in's pages were all just written
        margin.start()
        self.addCleanup(margin.stop)

    def temporary(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        return Path(folder.name)

    def write(self, page, *blocks):
        self.notion.applications.tracker._request('PATCH', f'blocks/{page}/children', {'children': list(blocks)})

    def watched(self, do):
        """(what `do` answered, every request it made)."""
        tracker, asked = self.notion.applications.tracker, []
        real = tracker._request

        def request(method, path, *rest, **options):
            asked.append((method, path))
            return real(method, path, *rest, **options)
        with mock.patch.object(tracker, '_request', request):
            return do(), asked

    def moved(self, before=None):
        mac = sqlite.open_store({'JOBADABRA_DATA_DIR': str(self.temporary())})
        self.addCleanup(mac.applications.db.close)
        done, asked = self.watched(lambda: move.move(self.notion, mac, before=before))
        self.assertTrue(done['ok'], done)
        held = {entity: move.prints(mac, entity) for entity in move.ENTITIES}
        return {key: done[key] for key in ('counts', 'joined', 'left')}, held, {path.split('/')[1] for _, path in asked if path.startswith('blocks/')}

    def ahead(self):
        done, asked = self.watched(lambda: move_ahead.read(self.notion, self.folder, apart=0))
        self.assertEqual([(m, p) for m, p in asked if m != 'GET' and not p.endswith('/query')], [], 'Notion is only read')
        self.assertEqual([p.name for p in self.folder.iterdir()], [move.READ], 'no store, no marker: only what was read')
        return done, move_known.load(self.folder / move.READ)

    def test_the_moves_result_is_the_same_with_and_without_what_was_read_ahead(self):
        plain = self.moved()
        done, before = self.ahead()
        self.assertTrue(done['ok'] and self.run in before and self.cron in before, done)
        after = self.moved(before)
        self.assertEqual(after[:2], plain[:2])
        self.assertTrue({self.run, self.cron} <= plain[2])
        self.assertEqual({self.run, self.cron} & after[2], set(), 'their pages were read ahead')

    def test_a_page_changed_or_new_since_is_read_by_the_move_and_a_deleted_one_does_not_come(self):
        gone = self.notion.insights.add({'title': 'Reply rate', 'body': 'Half'})['id']
        _, before = self.ahead()
        self.write(self.cron, said('A third board too'))
        new = self.notion.cron_runs.begin('Mail check', 'this Mac')['id']
        self.write(new, said('Nothing new'))
        self.notion.applications.tracker.trash_page(gone)
        stale = self.moved(before)
        self.assertEqual(stale[:2], self.moved()[:2])
        self.assertTrue({self.cron, new} <= stale[2])
        self.assertNotIn(gone, stale[1]['insights'])

    def test_a_stopped_reading_goes_on_where_it_was(self):
        with mock.patch.object(move_known, 'PART_EVERY_S', 0), mock.patch.object(self.notion.cron_runs, 'whole', side_effect=KeyboardInterrupt), self.assertRaises(KeyboardInterrupt):
            move_ahead.read(self.notion, self.folder, apart=0)
        self.assertIn(self.run, move_known.load(self.folder / move.READ))
        _, asked = self.watched(lambda: move_ahead.read(self.notion, self.folder, apart=0))
        self.assertNotIn(f'blocks/{self.run}/children?page_size=100', [path for _, path in asked])

    def test_requests_are_kept_apart(self):
        now, waits = [0.0], []

        class Tracker:
            def _request(self, *args):
                now[0] += 0.25
        tracker = Tracker()
        move_ahead._apart(tracker, 1.0, clock=lambda: now[0], sleep=lambda s: (waits.append(s), now.__setitem__(0, now[0] + s)))
        for _ in range(3):
            tracker._request('GET', 'x')
        self.assertEqual(waits, [0.75, 0.75])


if __name__ == '__main__':
    unittest.main()
