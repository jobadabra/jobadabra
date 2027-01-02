"""A found job's or event's page that only this app has ever written holds nothing a person typed, so the move does not ask Notion for it
(src/stores/notion_page.py note_untouched). Each condition broken once, and the page is read."""
import unittest
import urllib.error
from unittest import mock

from src.stores import notion, notion_page

BOT, PERSON = {'object': 'user', 'id': 'our-bot'}, {'object': 'user', 'id': 'a-person'}
MADE = '2026-12-01T10:00:00.000Z'
MATCHES = 'db-matches'


def page(**changed):
    found = {'id': 'p1', 'created_time': MADE, 'last_edited_time': MADE, 'created_by': BOT, 'last_edited_by': BOT, **changed}
    return {name: value for name, value in found.items() if value is not None}


class Tracker:
    def __init__(self, pages, refuses=False):
        self.pages, self.refuses, self.asked, self.database_id = pages, refuses, [], 'db-jobs'

    def query_database(self, _database_id, _filter=None):
        return self.pages

    def _request(self, _method, path, *_rest):
        if path == 'users/me':
            if self.refuses:
                raise urllib.error.HTTPError(path, 403, 'no', {}, None)
            return BOT
        self.asked.append(path)
        return {'results': [], 'has_more': False}

    def _children(self, block_id):
        self.asked.append(block_id)
        return []


@mock.patch.object(notion_page, 'SKIP_UNTOUCHED', True)   # ships off until a real page has shown what a typed block does to the page's own times
class UntouchedPageTests(unittest.TestCase):
    def asked(self, found, entity='matches', refuses=False):
        tracker = Tracker([found], refuses)
        stores = notion.open_store({'NOTION_MATCHES_DB': MATCHES, 'NOTION_EVENTS_DB': 'db-events', 'NOTION_EMPLOYERS_DB': 'db-employers'}, tracker)
        stores.stamps(entity)
        stores.typed_by_hand().left({'id': 'p1'})
        return tracker.asked

    def test_a_page_only_this_app_wrote_when_it_made_it_is_not_asked_for(self):
        for entity in ('matches', 'events'):
            self.assertEqual(self.asked(page(), entity), [], entity)

    def test_each_condition_broken_once_and_the_page_is_read(self):
        broken = {'made by another': page(created_by=PERSON), 'last changed by another': page(last_edited_by=PERSON),
                  'changed later': page(last_edited_time='2026-12-01T10:01:00.000Z'), 'no maker': page(created_by=None),
                  'no last editor': page(last_edited_by=None), 'no creation time': page(created_time=None, last_edited_time=None),
                  'no edit time': page(last_edited_time=None)}
        for why, found in broken.items():
            self.assertTrue(self.asked(found), why)

    def test_when_notion_will_not_say_who_we_are_every_page_is_read(self):
        self.assertTrue(self.asked(page(), refuses=True))

    def test_switched_off_every_page_is_read(self):
        with mock.patch.object(notion_page, 'SKIP_UNTOUCHED', False):
            self.assertTrue(self.asked(page()))

    def test_other_tables_are_always_read(self):
        self.assertTrue(self.asked(page(), entity='employers'))

    def test_a_page_changed_since_the_last_look_is_read(self):
        tracker = Tracker([page()])
        stores = notion.open_store({'NOTION_MATCHES_DB': MATCHES}, tracker)
        stores.stamps('matches')
        tracker.pages = [page(last_edited_by=PERSON)]
        stores.stamps('matches')
        stores.typed_by_hand().left({'id': 'p1'})
        self.assertTrue(tracker.asked)


if __name__ == '__main__':
    unittest.main()
