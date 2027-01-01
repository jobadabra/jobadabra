"""A posting's date reaches a store as a real ISO day or not at all (src/day.py): a bad one never stops an application."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

os.environ.setdefault('JOBADABRA_DATA_DIR', tempfile.mkdtemp())

from src import store  # noqa: E402
from src.day import iso_day, readable  # noqa: E402
from src.sources import ats  # noqa: E402
from src.stores import notion, rules  # noqa: E402

RSS = '''<rss><channel><item><guid>1</guid><title>Platform Engineer</title><link>https://example.test/jobs/1</link>
<pubDate>Wed, 11 Nov 2026 23:30:00 +0100</pubDate><description>Runs things.</description></item></channel></rss>'''
OLD = {'url': 'https://example.test/jobs/1', 'title': 'Platform Engineer', 'company': 'Example', 'posted_at': 'Wed, 11 Nov 2026 23:30:00 +0100'}


def sent_to_notion(job):
    """The properties of the page set_stage asks Notion to create for `job`."""
    sent = []

    class Tracker:
        def create_page(self, database_id, properties):
            sent.append(properties)
            return {'id': 'p1', 'properties': {}}
    apps = notion.Applications(Tracker(), 'db')
    apps.get, apps._writable = lambda url: None, lambda properties: properties
    apps.set_stage(rules.new_job(job), 'Saved')
    return sent[0]


class PostedDate(unittest.TestCase):
    def test_a_teamtailor_item_reaches_notion_as_an_iso_day(self):
        with mock.patch.object(ats, '_get', lambda *a, **k: RSS), mock.patch.object(ats, '_text', lambda *a, **k: RSS, create=True):
            [found] = ats.teamtailor('acme')
        self.assertEqual(found['date_posted'], '2026-11-11')
        db = store.connect(Path(tempfile.mkdtemp()) / 'jobs.sqlite')
        store.upsert_job(db, {**found, 'company': 'Example'}, 'Teamtailor', now='2026-11-12T10:00:00+00:00')
        job = dict(db.execute('SELECT * FROM jobs').fetchone())
        self.assertEqual(sent_to_notion({**job, 'company': 'Example'})['Posted'], {'date': {'start': '2026-11-11'}})

    def test_a_job_already_saved_with_the_e_mail_format_is_read_too(self):
        self.assertEqual(sent_to_notion(dict(OLD))['Posted'], {'date': {'start': '2026-11-11'}})
        self.assertEqual(rules.new_job({'url': OLD['url'], 'posted': OLD['posted_at']})['posted'], '2026-11-11')

    def test_an_unreadable_date_is_left_out_and_the_application_is_still_made(self):
        props = sent_to_notion({**OLD, 'posted_at': 'Wed, 11 No', 'first_seen_at': '2026-11-12T10:00:00+00:00'})
        self.assertEqual(props['Posted'], {'date': {'start': '2026-11-12'}})   # the day it was first seen, said in the note
        self.assertIn('Notes', props)
        self.assertNotIn('Posted', sent_to_notion({**OLD, 'posted_at': 'Wed, 11 No'}))

    def test_the_stored_posted_at_is_readable_or_untouched(self):
        db = store.connect(Path(tempfile.mkdtemp()) / 'jobs.sqlite')
        item = {'url': OLD['url'], 'title': 'Platform Engineer', 'company': 'Example', 'location': 'Geneva'}
        for given, kept in (('2026-11-11T08:00:00+00:00', '2026-11-11T08:00:00+00:00'), ('3 days ago', '2026-11-11T08:00:00+00:00'),
                            (OLD['posted_at'], '2026-11-11')):
            store.upsert_job(db, {**item, 'date_posted': given}, 'Example board', now='2026-11-12T10:00:00+00:00')
            self.assertEqual(db.execute('SELECT posted_at FROM jobs').fetchone()[0], kept)

    def test_only_a_real_day_comes_out(self):
        for given in ('', None, 'rolling', '2026-10', '3 days ago', 'Wed, 11 No', '2026-13-45', '1730000000'):
            self.assertEqual(iso_day(given), '', given)
        self.assertEqual(readable(OLD['posted_at']), '2026-11-11')   # what the window, the export and the phone get for a job saved before


if __name__ == '__main__':
    unittest.main()
