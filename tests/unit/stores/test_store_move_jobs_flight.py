"""Jobs' pages asked for several at a time (src/stores/move_reading.py ahead): written in the list's order, one fetch a job, a failed page ends the move with
that job and every later one not taken as read; the requests share one pace, a 429 is waited by all and only the refused request is sent again."""
import io
import json
import threading
import types
import unittest
import urllib.error
from unittest import mock

from src.notion import client, pace
from src.stores import move_reading

IDS = [f'job-{n}' for n in range(12)]


class Applications:
    def __init__(self, at_once=4, broken=None):
        self.asked, self.broken, self.together = [], broken, threading.Barrier(at_once)

    def page(self, app_id):
        self.asked.append(app_id)
        if app_id == self.broken:
            raise urllib.error.HTTPError(app_id, 500, 'Notion is down', {}, None)
        if len(self.asked) <= self.together.parties:
            self.together.wait(5)   # none of the first answers until that many are asked for at once
        return {'Pay': f'of {app_id}'}, [], []


def reading(applications):
    found = move_reading.Reading(types.SimpleNamespace(applications=applications, at_once=4))
    found.made_of = {job: [job] for job in IDS}
    return found, [{'id': job} for job in IDS]


class JobPagesAheadTests(unittest.TestCase):
    def test_four_are_asked_at_once_and_handed_on_in_the_lists_order_each_asked_once(self):
        applications = Applications()
        found, rows = reading(applications)
        got = [(row['id'], found.job(row)[0]()[0]) for row in found.ahead(rows)]
        self.assertEqual(got, [(job, {'Pay': f'of {job}'}) for job in IDS])
        self.assertEqual(sorted(applications.asked), sorted(IDS))

    def test_a_job_remembered_from_an_earlier_reading_is_not_asked_for(self):
        applications = Applications(1)
        found, rows = reading(applications)
        found.known.before = {job: {'stamp': '2026-12-01T00:00:00.000Z', 'at': found.known.at, 'made_of': [job], 'parts': 'print'} for job in IDS[1:]}
        found.known.stamps = {job: '2026-12-01T00:00:00.000Z' for job in IDS}
        self.assertEqual([found.job(row)[1] == 'print' for row in found.ahead(rows)], [False] + [True] * 11)
        self.assertEqual(applications.asked, [IDS[0]])

    def test_a_page_that_fails_ends_it_and_neither_it_nor_a_later_one_counts_as_read(self):
        found, rows = reading(Applications(broken=IDS[5]))
        with self.assertRaises(urllib.error.HTTPError):
            for row in found.ahead(rows):
                found.job(row)
        self.assertEqual(sorted(found.marks), sorted(IDS[:5]))


class SharedPaceTests(unittest.TestCase):
    def test_a_429_is_waited_by_all_and_only_the_refused_request_is_sent_again(self):
        sent, turns, calm = [], [], []

        def opener(request, timeout=0):
            path = request.full_url.rsplit('/v1/', 1)[1]
            sent.append(path)
            if 'job-3' in path and sent.count(path) == 1:
                raise urllib.error.HTTPError(path, 429, 'busy', {'Retry-After': '1'}, None)
            return io.BytesIO(json.dumps({'results': [], 'has_more': False}).encode())
        tracker = client.Tracker('token', 'database', opener=opener)
        tracker.sleep = lambda seconds: None
        with mock.patch.object(tracker, '_paced', lambda: True), mock.patch.object(pace, 'wait_turn', lambda token, sleep: turns.append(token)), \
                mock.patch.object(pace, 'calm_until', lambda token, until: calm.append(token)):
            list(move_reading.move_flight.ordered(IDS, tracker._children, 4))
        self.assertEqual(sorted(sent), sorted([f'blocks/{job}/children?page_size=100' for job in [*IDS, IDS[3]]]))
        self.assertEqual((len(turns), calm), (13, ['token']))


if __name__ == '__main__':
    unittest.main()
