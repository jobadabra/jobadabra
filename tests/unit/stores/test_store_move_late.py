"""Guard: data. What the one check must not lose (src/stores/move.py): an account record no listing returned stays unless Notion says its page is gone, and what is
written in Notion while the check runs is looked for once more before the switch. Made-up data and a made-up account."""
import types
import unittest
import urllib.error
from datetime import datetime, timezone
from unittest import mock

from src.stores import memory, move, move_sent, notion_page, server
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


class FoundJobTests(unittest.TestCase):
    """The account's id of a found job is made from its link, so Notion is asked for the page a reading saw it on."""
    def test_it_is_asked_about_by_that_page_and_stays_when_no_page_is_known(self):
        asked = []
        source = types.SimpleNamespace(gone=lambda page: asked.append(page) or page == 'trashed')
        reading = move.Reading(source, before={'there': {'key': 'one'}, 'trashed': {'key': 'two'}})
        kept = [reading.keeps('account-1', 'one'), reading.keeps('account-2', 'two'), reading.keeps('account-3', 'never seen')]
        self.assertEqual((kept, asked, len(reading.unlisted)), ([True, False, True], ['there', 'trashed'], 2))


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

    def test_only_an_archived_or_trashed_page_is_gone_and_a_404_says_nothing(self):
        refused = lambda code: urllib.error.HTTPError('u', code, 'x', {}, None)
        self.assertTrue(self.answering({'archived': True}))
        self.assertTrue(self.answering({'in_trash': True}))
        self.assertFalse(self.answering({'archived': False, 'in_trash': False}))
        for error in (refused(404), refused(500), refused(401), urllib.error.URLError('down')):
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

    def test_a_job_sent_in_the_same_minute_as_its_last_edit_is_still_brought_over(self):
        self.stamped()   # no write here changes a time: Notion tells them to the minute
        job, done_once = self.home.applications, []
        two = job.get('https://jobs.example.com/2')['id']

        def report(entity, now, total, **how):
            if entity == 'texts' and how.get('result') and not done_once:
                done_once.append(job.update(two, {'stage': 'Applied', 'applied_on': '2027-01-02'}))
        done = self.check(report=report)
        self.assertTrue(done['ok'], done)
        self.assertEqual(self.held().applications.by_id(two)['stage'], 'Applied')

    def test_a_job_sent_after_the_late_look_stops_the_move(self):
        self.stamped()
        readings, written, real_reading, real_files = [], [], move.Reading.__init__, move._files
        send = self.send_while_checking()

        def reading(found, *args, **how):
            readings.append(1)
            real_reading(found, *args, **how)

        def files(*args, **how):
            if len(readings) == 2 and not written:   # the late reading has read the jobs
                written.append(self.home.applications.update(self.two, {'stage': 'Interview'}))
            return real_files(*args, **how)
        with mock.patch.object(move.Reading, '__init__', reading), mock.patch.object(move, '_files', files):
            done = self.check(report=send)
        self.assertEqual((done['ok'], done.get('why'), done.get('differs')), (False, 'differs', {'applications': 1}), done)

    def test_a_send_in_flight_past_the_last_look_is_brought_over_by_the_look_after_the_switch(self):
        """Another computer's Submit is pressed during the late reading and reaches Notion only after the move's last look: the move cannot see it. The look
        after the switch (move_sent.py) marks it on the account, and nothing is sent automatically before that look (desktop/lib/notion-sent-look.js)."""
        three = self.home.applications.create({'url': 'https://jobs.example.com/in-flight', 'title': 'Lead'}, 'Saved')['id']
        self.stamped()
        self.assertTrue(self.check(report=self.send_while_checking())['ok'])   # the change that brings the late reading
        self.home.applications.update(three, {'stage': 'Applied', 'applied_on': '2027-01-02'})   # the press reaches Notion now
        self.assertEqual(self.held().applications.by_id(three)['stage'], 'Saved')
        account = self.account()
        account.sync.refresh()
        self.assertEqual(move_sent.bring(self.home.applications, account.applications)['brought'], 1)
        row = self.held().applications.by_id(three)
        self.assertEqual((row['stage'], row['applied_on']), ('Applied', '2027-01-02'))

    def test_what_the_late_reading_brought_over_is_told_as_brought_over(self):
        self.stamped()
        send, told = self.send_while_checking(), {}

        def report(entity, now, total, **how):
            send(entity, now, total, **how)
            if how.get('result'):
                told[entity] = (now, total)
        self.assertTrue(self.check(report=report)['ok'])
        self.assertEqual((told['applications'][1], told['events'][1]), (1, 1), told)

    def test_the_late_reading_is_told_so_the_window_never_stands_still(self):
        self.stamped()
        send, steps = self.send_while_checking(), []

        def report(entity, now, total, **how):
            send(entity, now, total, **how)
            if how.get('reading') and entity == 'applications':
                steps.append(how.get('again', 0))
        self.assertTrue(self.check(report=report)['ok'])
        self.assertTrue([again for again in steps if again], steps)   # the late reading's own, after the first reading's

    def readings_with_pages_edited(self, when):
        self.stamped()
        self.home.stamps = lambda entity: {row['id']: when for row in ([] if entity == 'texts' else move._rows(self.home, entity))}
        readings, real = [], move.Reading.__init__

        def reading(found, *args, **how):
            readings.append(1)
            real(found, *args, **how)
        with mock.patch.object(move.Reading, '__init__', reading):
            self.assertTrue(self.check()['ok'])
        return len(readings)

    def test_pages_edited_just_before_the_reading_are_looked_at_again_though_their_time_stands(self):
        """Notion tells an edit time to the minute: a later change in the same minute leaves it as it was."""
        just_now = datetime.now(timezone.utc).replace(second=0, microsecond=0).isoformat()   # clock: relative to the moment the move under test runs
        self.assertEqual(self.readings_with_pages_edited(just_now), 2)

    def test_pages_edited_long_ago_are_not_read_again(self):
        self.assertEqual(self.readings_with_pages_edited('2026-12-01T10:00:00.000Z'), 1)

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
