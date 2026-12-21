"""Guard: data — a table kept on this computer shows what Notion holds: changed, new and deleted rows, and a wrong or lost copy heals (src/notion/kept_table.py, A139)."""
import contextlib
from datetime import datetime, timedelta, timezone
import io
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src.notion import kept_table

DAY = 86400


class FakeNotion:
    """One database as Notion answers for it: times rounded down to the minute, 100 rows a page, a deleted row only missing."""
    def __init__(self, rows=0):
        self.clock = datetime(2026, 12, 1, tzinfo=timezone.utc)
        self.rows, self.asked = {}, []
        for number in range(rows):
            self.write(f'r{number:04}', f'job {number}')
            self.clock += timedelta(seconds=30)

    def _minute(self):
        return self.clock.replace(second=0, microsecond=0).isoformat().replace('+00:00', '.000Z')

    def write(self, row_id, title):
        made = self.rows.get(row_id, {}).get('created_time') or self._minute()
        self.rows[row_id] = {'id': row_id, 'created_time': made, 'last_edited_time': self._minute(), 'url': f'https://notion/{row_id}', 'icon': None,
                             'properties': {'Job': {'type': 'title', 'title': [{'plain_text': title, 'annotations': {'bold': False}, 'href': None}]}, 'Score': {'number': 7}}}

    def _request(self, method, path, body=None):
        self.asked.append(body)
        found = list(self.rows.values())
        if 'filter' in body:
            field = body['filter']['timestamp']
            found = [row for row in found if row[field] >= body['filter'][field]['on_or_after']]
        for sort in body.get('sorts', []):
            found.sort(key=lambda row: row[sort['timestamp']])
        start = int(body.get('start_cursor') or 0)
        size = body['page_size']
        more = start + size < len(found)
        return {'results': found[start:start + size], 'has_more': more, 'next_cursor': str(start + size) if more else None}


class KeptTableTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder, self.now = Path(folder.name), 1_000_000.0

    def read(self, notion):
        notion.asked.clear()
        pages = kept_table.rows(notion, 'db-1', folder=self.folder, now=lambda: self.now)
        return {page['id']: page['properties']['Job']['title'][0]['plain_text'] for page in pages}

    def truth(self, notion):
        return {key: row['properties']['Job']['title'][0]['plain_text'] for key, row in notion.rows.items()}

    def file(self):
        return next(self.folder.glob('*.sqlite'))

    def test_the_first_read_is_whole_and_the_next_asks_twice(self):
        notion = FakeNotion(1050)
        self.assertEqual(self.read(notion), self.truth(notion))
        self.assertEqual(len(notion.asked), 11)
        self.assertEqual(self.read(notion), self.truth(notion))
        self.assertEqual(len(notion.asked), 2, 'what changed, and one block looked at again')

    def test_a_changed_and_a_new_row_show_at_once(self):
        notion = FakeNotion(300)
        self.read(notion)
        notion.clock += timedelta(hours=1)
        notion.write('r0005', 'renamed')
        notion.write('new', 'found today')
        self.assertEqual(self.read(notion), self.truth(notion))

    def test_two_edits_in_one_minute_are_both_seen(self):
        notion = FakeNotion(300)
        self.read(notion)
        notion.clock += timedelta(hours=1)
        notion.write('r0005', 'first')
        self.read(notion)
        notion.clock += timedelta(seconds=20)
        notion.write('r0005', 'second')
        self.assertEqual(self.read(notion)['r0005'], 'second')

    def test_a_deleted_row_goes_once_its_block_is_looked_at_and_no_other_row_does(self):
        notion = FakeNotion(450)
        self.read(notion)
        gone = ['r0000', 'r0220', 'r0449']   # the first, one in the middle and the newest
        for key in gone:
            del notion.rows[key]
        for _ in range(5):
            shown = self.read(notion)
            self.assertLessEqual(set(self.truth(notion)), set(shown), 'a row Notion holds is never dropped')
        self.assertEqual(shown, self.truth(notion))

    def test_many_rows_made_in_one_minute_do_not_stop_the_look(self):
        notion = FakeNotion(20)
        for number in range(250):
            notion.write(f's{number:04}', 'same minute')
        notion.clock += timedelta(hours=1)
        notion.write('last', 'later')
        self.read(notion)
        del notion.rows['s0240'], notion.rows['last']
        for _ in range(4):
            shown = self.read(notion)
        self.assertEqual(shown, self.truth(notion))

    def test_a_page_the_app_trashed_goes_at_once(self):
        notion = FakeNotion(450)
        self.read(notion)
        del notion.rows['r0220']
        kept_table.forget('r0220', folder=self.folder)
        self.assertEqual(self.read(notion), self.truth(notion))
        kept_table.forget('r0220', folder=self.folder / 'none')

    def test_a_copy_no_round_finished_for_a_week_is_read_whole(self):
        notion = FakeNotion(450)
        self.read(notion)
        del notion.rows['r0221']
        self.now += 7 * DAY + 1
        self.assertEqual(self.read(notion), self.truth(notion))
        self.assertEqual(len(notion.asked), 5)

    def test_a_finished_round_counts_as_a_whole_read(self):
        notion = FakeNotion(250)
        self.read(notion)
        for _ in range(12):   # one read a day: a round is 3 of them
            self.now += DAY
            self.read(notion)
            self.assertIn('filter', notion.asked[0], 'never read whole while the rounds finish')

    def test_a_clock_set_back_reads_whole(self):
        notion = FakeNotion(150)
        self.read(notion)
        self.now -= 3 * DAY
        self.read(notion)
        self.assertEqual(len(notion.asked), 2)
        self.assertNotIn('filter', notion.asked[0])

    def test_a_broken_or_lost_copy_is_read_again(self):
        notion = FakeNotion(150)
        self.read(notion)
        self.file().write_bytes(b'not a database')
        self.assertEqual(self.read(notion), self.truth(notion))
        db = sqlite3.connect(self.file())
        db.execute("DELETE FROM meta WHERE name = 'edited'")
        db.commit()
        db.close()
        self.assertEqual(self.read(notion), self.truth(notion))
        self.assertNotIn('filter', notion.asked[0], 'its marker is missing: read whole')
        self.file().unlink()
        self.assertEqual(self.read(notion), self.truth(notion))

    def test_a_wrong_row_in_the_copy_heals(self):
        notion = FakeNotion(250)
        self.read(notion)
        db = sqlite3.connect(self.file())
        db.execute("UPDATE pages SET page = replace(page, 'job 30\"', 'wrong\"') WHERE id = 'r0030'")
        db.execute("DELETE FROM pages WHERE id = 'r0040'")
        db.commit()
        db.close()
        said = io.StringIO()
        with contextlib.redirect_stderr(said):
            for _ in range(3):
                shown = self.read(notion)
        self.assertEqual(shown, self.truth(notion))
        self.assertEqual([line.split(', ')[-1] for line in said.getvalue().splitlines()], ['2 wrong', '0 wrong', '0 wrong'], 'the log says the copy had them wrong')

    def test_a_read_that_fails_keeps_the_copy_and_says_so(self):
        notion = FakeNotion(150)
        self.read(notion)
        notion.clock += timedelta(hours=1)
        notion.write('r0005', 'renamed')
        ask, notion._request = notion._request, lambda *_: (_ for _ in ()).throw(OSError('offline'))
        with self.assertRaises(OSError):
            self.read(notion)
        notion._request = ask
        self.assertEqual(self.read(notion), self.truth(notion))

    def test_no_place_to_keep_it_reads_whole_every_time(self):
        notion = FakeNotion(150)
        self.folder = self.folder / 'a-file'
        self.folder.write_text('')
        for _ in range(2):
            self.assertEqual(self.read(notion), self.truth(notion))
            self.assertEqual(len(notion.asked), 2)

    def test_the_jobs_list_is_the_same_from_the_copy_and_a_trashed_row_leaves_it(self):
        """Tracker.notion_jobs(kept=True), as the app's Jobs list asks for it, beside the whole read."""
        from src.notion import client
        notion, tracker = FakeNotion(), client.Tracker('token', 'apps')
        for number in range(250):
            notion.write(f'r{number:04}', 'SRE')
            notion.rows[f'r{number:04}']['properties'].update({
                'Job URL': {'type': 'url', 'url': f'https://jobs.example/{number}'}, 'Status': {'type': 'select', 'select': {'name': 'Open', 'color': 'green'}},
                'Reason': {'type': 'rich_text', 'rich_text': [{'plain_text': 'fits ', 'href': None}, {'plain_text': 'well', 'annotations': {'bold': True}}]},
                'Posted': {'type': 'date', 'date': {'start': '2026-12-01', 'end': None}}, 'CV evidence': {'type': 'rich_text', 'rich_text': []}})
            notion.clock += timedelta(seconds=30)
        asked = []

        def answer(method, path, body=None):
            asked.append((method, path))
            if method == 'PATCH':
                return notion.rows.pop(path.split('/')[1])
            return {'results': [], 'has_more': False} if 'apps' in path else notion._request(method, path, body)
        with mock.patch.object(client, 'MATCHES_DATABASE_ID', 'matches'), mock.patch.object(kept_table, 'FOLDER', self.folder), mock.patch.object(tracker, '_request', answer):
            by_url = lambda rows: {row['url']: row for row in rows}
            whole = by_url(tracker.notion_jobs())
            self.assertEqual(by_url(tracker.notion_jobs(kept=True)), whole)
            asked.clear()
            self.assertEqual(by_url(tracker.notion_jobs(kept=True)), whole)
            self.assertEqual(len(asked), 3, 'what changed, one block, and the Applications table')
            self.assertEqual(whole['https://jobs.example/7']['reason'], 'fits well')
            tracker.trash_page('r0007')
            self.assertEqual(len(tracker.notion_jobs(kept=True)), 249)


if __name__ == '__main__':
    unittest.main()
