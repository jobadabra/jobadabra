"""A filter on a select choice Notion does not know yet finds no rows instead of failing the read (src/notion/unknown_option.py).
13 Dec 2026: Full automation asks "was this job sent already?" before its first Submit; in Notion that failed until the first such event existed, so it could never submit."""
import io
import json
import re
import unittest
import urllib.error

from src.notion.client import Tracker
from src.stores.notion import Events

KNOWN = ('Applied', 'Rejected')


class Answer(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def refusal(column, option):
    message = f'select option "{option}" not found for property "{column}". Available options: "Applied", "Rejected".'
    return urllib.error.HTTPError('https://api.notion.com/v1/x', 400, 'Bad Request', {}, io.BytesIO(json.dumps({'message': message}).encode()))


def notion(sent, rows=()):
    """A Notion that refuses the first unknown Kind or Stage of a filter, as the real one does."""
    def opener(request, timeout):
        body = json.loads(request.data)
        sent.append(body.get('filter'))
        for column, option in re.findall(r'"property": "(Kind|Stage)", "select": {"equals": "([^}]*)"}', json.dumps(body.get('filter') or {})):
            if option not in KNOWN:
                raise refusal(column, option)
        return Answer(json.dumps({'results': list(rows), 'has_more': False}).encode())
    return Tracker('t', 'db', opener=opener, sleep=lambda _: None)


def is_(column, option):
    return {'property': column, 'select': {'equals': option}}


class UnknownOptionTest(unittest.TestCase):
    def test_an_event_kind_never_written_has_no_events(self):
        sent = []
        self.assertEqual(Events(notion(sent), 'events').list(kind='Background submit reserved'), [])
        self.assertEqual(Events(notion(sent), 'events').list(app_id='a1', kind='Background submit reserved'), [])
        self.assertEqual(len(sent), 2, 'a filter that can find nothing is not asked again')

    def test_the_known_choices_of_an_or_are_still_asked(self):
        sent, row = [], {'id': 'r1'}
        found = notion(sent, [row])._query({'or': [is_('Stage', 'New one'), is_('Stage', 'Applied'), is_('Stage', 'Another')]})
        self.assertEqual(found, [row])
        self.assertEqual(sent[-1], {'or': [is_('Stage', 'Applied')]})

    def test_every_other_refusal_still_fails(self):
        def opener(request, timeout):
            raise urllib.error.HTTPError('https://api.notion.com/v1/x', 400, 'Bad Request', {}, io.BytesIO(b'{"message": "Kind is not a property that exists."}'))
        with self.assertRaises(urllib.error.HTTPError):
            Tracker('t', 'db', opener=opener)._query(is_('Kind', 'Applied'))
        calls = []

        def stubborn(request, timeout):
            calls.append(1)
            raise refusal('Kind', 'Not in the filter')
        with self.assertRaises(urllib.error.HTTPError):
            Tracker('t', 'db', opener=stubborn)._query(is_('Kind', 'Applied'))
        self.assertEqual(len(calls), 1, 'never asked again unchanged')


if __name__ == '__main__':
    unittest.main()
