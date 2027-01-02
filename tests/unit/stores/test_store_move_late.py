"""Guard: data. What the one check must not lose (src/stores/move.py): an account record no listing returned stays unless Notion says its page is gone, and what is
written in Notion while the check runs is looked for once more before the switch. Made-up data and a made-up account."""
import unittest
import urllib.error
from unittest import mock

from src.stores import memory, move, notion_page, server
from tests.unit.stores.test_store_move import URL, fill
from tests.unit.stores.test_store_server import Site, folder, own_jobs_db


class Checked(unittest.TestCase):
    def setUp(self):
        self.site, self.home = Site(), memory.open_store({})
        self.app = fill(self.home)
        self.env = folder(self)
        own_jobs_db(self)
        move.move(self.home, self.account(), rounds=1)   # the copy in the open

    def account(self):
        return server.open_store(self.env, site=self.site)

    def check(self, **how):
        return move.move(self.home, self.account(), begun=True, check=True, **how)

    def held(self):
        fresh = server.open_store(folder(self), site=self.site)
        fresh.sync.refresh()
        return fresh


class MissingFromAListingTests(Checked):
    """A list that shifts while it is read can skip a row: taken for deleted, the account lost it and the move called itself complete."""

    def setUp(self):
        super().setUp()
        self.other = self.home.events.add(self.app, 'Applying', '2027-01-02')['id']
        self.assertTrue(self.check()['ok'])
        whole = self.home.events.list
        self.home.events.list = lambda *a, **k: [row for row in whole(*a, **k) if row['id'] != self.other]

    def test_it_stays_and_is_counted_when_notion_says_the_page_is_there_or_does_not_say(self):
        def no_answer(page_id):
            raise urllib.error.URLError('down')
        for answer in (lambda page_id: False, no_answer):
            self.home.gone = answer
            done = self.check()
            self.assertEqual((done['ok'], done.get('unlisted')), (True, 1), done)
            self.assertIn(self.other, [row['id'] for row in self.held().events.list()])

    def test_it_goes_only_when_notion_says_the_page_is_gone(self):
        asked = []
        self.home.gone = lambda page_id: asked.append(page_id) or True
        done = self.check()
        self.assertEqual((done['ok'], done.get('unlisted'), asked), (True, None, [self.other]), done)
        self.assertNotIn(self.other, [row['id'] for row in self.held().events.list()])


class NotionSaysGoneTests(unittest.TestCase):
    def answering(self, answer):
        def request(method, path):
            if isinstance(answer, Exception):
                raise answer
            return answer
        stores = notion_page.Noted()
        stores.applications = mock.Mock()
        stores.applications.tracker._request = request
        return stores.gone('p1')

    def test_only_a_missing_or_trashed_page_is_gone(self):
        refused = lambda code: urllib.error.HTTPError('u', code, 'x', {}, None)
        self.assertTrue(self.answering(refused(404)))
        self.assertTrue(self.answering({'archived': True}))
        self.assertTrue(self.answering({'in_trash': True}))
        self.assertFalse(self.answering({'archived': False, 'in_trash': False}))
        for error in (refused(500), refused(401), urllib.error.URLError('down')):
            with self.assertRaises(type(error)):
                self.answering(error)


class WrittenDuringTheCheckTests(Checked):
    def stamped(self):
        """Gives the source Notion's edit times: a number per page, higher after each write."""
        self.edits = {}
        self.home.stamps = lambda entity: {row['id']: str(self.edits.get(row['id'], 0)) for row in ([] if entity == 'texts' else move._rows(self.home, entity))}

    def send_while_checking(self):
        """Another computer sends the application after the check has read the jobs and the events."""
        done, job = [], self.home.applications
        self.two = job.get('https://jobs.example.com/2')['id']
        self.assertEqual(self.held().applications.by_id(self.two)['stage'], 'Saved')

        def report(entity, now, total, **how):
            if entity == 'texts' and how.get('result') and not done:   # every table has been read
                done.append(1)
                job.update(self.two, {'stage': 'Applied', 'applied_on': '2027-01-02'})
                event = self.home.events.add(self.two, 'Applied', '2027-01-02')['id']
                self.edits.update({self.two: 1, event: 1})
        return report

    def test_a_job_sent_during_the_check_is_on_the_account_as_sent_so_it_is_never_offered_again(self):
        self.stamped()
        done = self.check(report=self.send_while_checking())
        self.assertTrue(done['ok'], done)
        held = self.held()
        self.assertEqual((held.applications.by_id(self.two)['stage'], held.applications.by_id(self.two)['applied_on']), ('Applied', '2027-01-02'))
        self.assertEqual([row['kind'] for row in held.events.list(app_id=self.two)], ['Applied'])
        self.assertEqual(done['counts']['events'], len(held.events.list()))

    def test_nothing_written_meanwhile_is_one_reading(self):
        self.stamped()
        readings, real = [], move.Reading.__init__

        def reading(found, *args, **how):
            readings.append(1)
            real(found, *args, **how)
        with mock.patch.object(move.Reading, '__init__', reading):
            self.assertTrue(self.check()['ok'])
        self.assertEqual(len(readings), 1)

    def test_it_looks_once_more_only_however_long_the_writing_goes_on(self):
        self.stamped()
        asked, real = [], self.home.stamps

        def always_newer(entity):
            asked.append(entity)
            return {page: f'{stamp}-{len(asked)}' for page, stamp in real(entity).items()}
        self.home.stamps = always_newer
        self.assertTrue(self.check()['ok'])
        self.assertEqual(asked.count('events'), 2, asked)

    def test_what_the_account_gets_wrong_of_the_late_change_is_never_called_equal(self):
        self.stamped()
        report, real = self.send_while_checking(), self.site.put

        def put(table, record, data):
            if table == 'applications' and data and data.get('applied_on') == '2027-01-02':
                data = {**data, 'stage': 'Saved'}
            return real(table, record, data)
        with mock.patch.object(self.site, 'put', put):
            done = self.check(report=report)
        self.assertEqual((done['ok'], done['why']), (False, 'differs'), done)


if __name__ == '__main__':
    unittest.main()
