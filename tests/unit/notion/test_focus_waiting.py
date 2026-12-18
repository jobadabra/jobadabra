"""Focus's waiting answers: how long each one has waited, and the replies and bookings older than two weeks, which ask "Still interested?" and leave every count. Made-up rows."""
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src import focus, focus_cards, focus_waiting, ledger_store, notification_language  # noqa: E402
from tests.unit.notion.test_focus import event, row  # noqa: E402
from tests import zone  # noqa: E402

setUpModule, tearDownModule = zone.pinned()
NOW = datetime(2026, 12, 12, 10, tzinfo=timezone.utc)
ROOT = Path(__file__).resolve().parents[3]


def ago(days, hour=10):
    return (NOW.replace(hour=hour) - timedelta(days=days)).isoformat()


class Waiting(unittest.TestCase):
    def items(self, *events, rows=None, books=False):
        with mock.patch('src.focus_waiting.meanings.asks_to_book', return_value=books):
            return focus.build(rows or [row('a', 'Birch Bank', 'Analyst', stage='Screening')], list(events), target=0, now=NOW)

    def only(self, kind, data):
        return next((item for item in data['items'] if item['kind'] == kind), None)

    def test_an_answer_says_its_age_its_day_and_what_they_said(self):
        item = self.only('reply', self.items(event('a', 'Reply received', ago(10), note='They asked for your CV (email: "Your application")')))
        self.assertEqual(item['age'], 'Waiting 10 days · since 2 Dec · last: They asked for your CV')
        self.assertEqual(item['displayCopy']['age']['separator'], ' · ', 'each part is translated by the window')

    def test_today_yesterday_and_the_persons_own_midnight(self):
        self.assertTrue(self.only('reply', self.items(event('a', 'Reply received', ago(0))))['age'].startswith('Today · last: '))
        self.assertTrue(self.only('reply', self.items(event('a', 'Reply received', ago(1))))['age'].startswith('Yesterday · last: '))
        late = '2026-12-10T23:30:00+00:00'   # 00:30 on 11 Dec in Zurich: yesterday there, two days ago in UTC
        self.assertTrue(self.only('reply', self.items(event('a', 'Reply received', late)))['age'].startswith('Yesterday'))

    def test_what_happened_last_when_the_note_does_not_say_it(self):
        link = 'Booking link: https://calendly.example/x'
        self.assertIn('last: they asked you to pick a time', self.only('book', self.items(event('a', 'Reply received', ago(3), note=link), books=True))['age'])
        self.assertIn('last: they made an offer', self.only('offer', self.items(event('a', 'Offer', ago(3))))['age'])
        self.assertIn('last: they wrote to you about a job', self.only('reply', self.items(event('a', 'Recruiter lead', ago(3), note='Recruiter email: "Hi"')))['age'])
        self.assertIn('last: they wrote to you', self.only('reply', self.items(event('a', 'Reply received', ago(3), note=link)))['age'])

    def test_after_two_weeks_each_kind_asks_still_interested_and_leaves_up_next(self):
        for kind, books in (('Reply received', False), ('Reply received', True), ('Recruiter lead', False)):
            with self.subTest(kind=kind, books=books):
                before = self.items(event('a', kind, ago(13)), books=books)
                self.assertIsNone(self.only('still', before))
                self.assertEqual(before['items'][0]['place'], 'up_next')
                data = self.items(event('a', kind, ago(14)), books=books)
                self.assertFalse([item for item in data['items'] if item['kind'] in focus_waiting.KINDS])
                item = self.only('still', data)
                self.assertEqual((item['headline'], item['place'], item['link_label']), ('Still interested in Birch Bank?', 'suggestions', 'Reply'))
                self.assertTrue(item['age'].startswith('Waiting 2 weeks · since 28 Nov'))
        self.assertTrue(self.only('still', self.items(event('a', 'Reply received', ago(27))))['age'].startswith('Waiting 3 weeks'))

    def test_an_offer_stays_your_move_whatever_its_age(self):
        data = self.items(event('a', 'Offer', ago(27)))
        offer = self.only('offer', data)
        self.assertEqual((offer['place'], offer['done']), ('up_next', True))
        self.assertTrue(offer['age'].startswith('Waiting 3 weeks · since 15 Nov'))
        self.assertIsNone(self.only('still', data))
        self.assertIn('1 waiting for you', focus.reminder_card(data, now=NOW))

    def test_an_old_message_before_an_interview_ahead_asks_nothing(self):
        rows = [row('a', 'Birch Bank', 'Analyst', stage='Interview scheduled', interview='2026-12-15T09:00:00Z')]
        data = self.items(event('a', 'Reply received', ago(20)), rows=rows)
        self.assertIsNone(self.only('still', data))
        self.assertIsNotNone(self.only('prepare', data))

    def test_the_reminder_counts_only_what_still_waits(self):
        rows = [row('a', 'Birch Bank', 'Analyst', stage='Screening'), row('b', 'Cedar Labs', 'Analyst', stage='Screening')]
        data = self.items(event('a', 'Reply received', ago(20)), event('b', 'Reply received', ago(10), note='They asked for your <CV>'), rows=rows)
        self.assertIn('1 person waits for your answer: Cedar Labs', focus.reminder(data, now=NOW))
        card = focus.reminder_card(data, now=NOW)
        self.assertIn('1 waiting for you', card)
        self.assertNotIn('Birch Bank', card)
        self.assertIn('Waiting 10 days · since 2 Dec · last: They asked for your &lt;CV&gt;', card)

    def test_every_item_about_a_job_says_how_long_since_its_last_event(self):
        """Owner, 13 Dec 2026: "like when it was the last activity … since when it waits"."""
        booked = event('a', 'Interview scheduled', ago(5))
        cases = {   # kind: (the row, its events, the line)
            'feedback': (row('a', 'Birch Bank', 'Analyst', stage='Rejected'), [event('a', 'Screening', ago(20)), event('a', 'Rejected', ago(5))], 'last: they said no'),
            'feedback_wait': (row('a', 'Birch Bank', 'Analyst', stage='Rejected'), [event('a', 'Rejected', ago(9)), event('a', 'Feedback requested', ago(5))], 'last: you asked for feedback'),
            'happened': (row('a', 'Birch Bank', 'Analyst', stage='Interview scheduled', interview=ago(5)), [event('a', 'Interview scheduled', ago(9))], 'last: the interview'),
            'details': (row('a', '', 'Analyst', stage='Interview scheduled', interview='2026-12-15T09:00:00Z'), [booked], 'last: an interview was booked'),
        }
        for kind, (record, events, last) in cases.items():
            with self.subTest(kind=kind):
                self.assertEqual(self.only(kind, self.items(*events, rows=[record]))['age'], f'Waiting 5 days · since 7 Dec · {last}')
        received = {**row('a', 'Birch Bank', 'Analyst', stage='Rejected'), 'employer_feedback': 'More SQL'}
        item = self.only('feedback_review', self.items(event('a', 'Rejected', ago(9)), event('a', 'Feedback received', ago(5)), rows=[received]))
        self.assertEqual(item['age'], 'Waiting 5 days · since 7 Dec · last: they sent you feedback')

    def test_the_last_event_is_one_that_happened_and_not_the_apps_own_bookkeeping(self):
        events = [event('a', 'Screening', ago(20)), event('a', 'Rejected', ago(5)), {**event('a', 'Rejected', ago(1)), 'source': 'Notion edit'},
                  event('a', 'Interviewing', (NOW + timedelta(days=3)).isoformat())]
        self.assertTrue(self.only('feedback', self.items(*events, rows=[row('a', 'Birch Bank', 'Analyst', stage='Rejected')]))['age'].startswith('Waiting 5 days'))

    def test_an_item_that_already_counts_its_days_or_is_about_no_job_says_nothing_twice(self):
        follow = self.only('follow_up', self.items(event('a', 'Replied', ago(5))))
        self.assertEqual((follow['age'], any('no reply' in part for part in follow['meta'])), ('', True))
        ahead = [row('a', 'Birch Bank', 'Analyst', stage='Interview scheduled', interview='2026-12-15T09:00:00Z')]
        self.assertEqual(self.only('prepare', self.items(event('a', 'Interview scheduled', ago(5)), rows=ahead))['age'], '')
        self.assertEqual(next(item for item in focus.build([], [], target=5, now=NOW)['items'] if item['kind'] == 'apply')['age'], '')

    def test_the_card_says_the_age_of_feedback_and_not_of_an_interview_ahead(self):
        rows = [row('a', 'Birch Bank', 'Analyst', stage='Rejected'), {**row('b', 'Cedar Labs', 'Analyst', stage='Rejected'), 'employer_feedback': 'More SQL'},
                row('c', 'Maple Health', 'Analyst', stage='Interview scheduled', interview='2026-12-13T09:00:00Z')]
        data = self.items(event('a', 'Screening', ago(20)), event('a', 'Rejected', ago(5)), event('b', 'Feedback received', ago(3)), event('c', 'Interview scheduled', ago(1)), rows=rows)
        card = str(focus.reminder_card(data, now=NOW))
        self.assertIn('• <b>Birch Bank</b> · Ask what decided it: one point helps your next interview.\nWaiting 5 days · since 7 Dec · last: they said no', card)
        self.assertIn('• <b>Cedar Labs</b> · Review one learning point before your next interview.\nWaiting 3 days · since 9 Dec · last: they sent you feedback', card)
        self.assertIn('• <b>Maple Health</b> · Interview soon.', card)
        self.assertNotIn('an interview was booked', card, 'the interview date matters, not the day it was booked')

    def test_the_app_and_the_card_say_one_line_in_english_for_every_last_event(self):
        for code in focus_waiting.LAST:
            for days in (0, 1, 5, 20):
                item = {'waited': {'days': days, 'at': ago(days), 'last': code, 'note': ''}}
                self.assertEqual(str(focus_cards.waiting(item)), str(focus_waiting.age_words(item)))

    def test_the_telegram_line_in_every_language_names_the_day_and_the_count(self):
        item = self.only('book', self.items(event('a', 'Reply received', ago(10)), books=True))
        card = focus.reminder_card({'today': {'applied': 0, 'target': 0}, 'items': [item]}, now=NOW)
        said = {}
        for file in sorted((ROOT / 'src/notification_catalogs').glob('*.json')):
            said[file.stem] = str(notification_language.projection(card, locale=file.stem)[0])
            self.assertIn('10', said[file.stem])
            self.assertNotIn('{', said[file.stem])
        self.assertEqual(len(set(said.values())), 7)
        self.assertIn('seit 2. Dez.', said['de'])
        self.assertIn('Ждёт 10 дней · с 2 дек.', said['ru'])

    def test_dismiss_ends_the_application_in_the_store_so_the_question_does_not_come_back(self):
        from src.stores import memory, rules
        stores, url = memory.open_store(), 'https://jobs.example/1'
        app, _ = rules.mark(stores, {'url': url, 'title': 'Analyst', 'company': 'Birch Bank'}, 'Screening')
        rules.add_event(stores, app, 'Reply received', 'Gmail', at=ago(20))
        kinds = lambda: {item['kind'] for item in focus.build(stores.applications.list(), stores.events.list(), target=0, now=NOW)['items']}  # noqa: E731
        self.assertIn('still', kinds())
        rules.mark(stores, {'url': url}, 'Dismissed')
        self.assertIn('still', kinds(), 'a soft stage never replaces Screening: the button may not use it')
        ledger_store.set_stage(stores, url, 'Withdrawn', 'CLI', 'Marked in Jobadabra')
        self.assertNotIn('still', kinds())


if __name__ == '__main__':
    unittest.main()
