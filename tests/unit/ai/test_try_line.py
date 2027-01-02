"""The Monday report's last block (src/ai/try_line.py; owner, 13 Dec 2026): one fixed name in, the engine's own words out, in the person's language.
Guard: privacy — nothing but a known name and a number reaches the message, so the app's environment can never put text in it."""
import contextlib
import io
import os
import unittest
from datetime import datetime, timezone
from unittest import mock

from src import notification_language
from src.ai import insights, try_line
from tests.unit.ai.test_insights import OWED, WEEKLY, FakeClient, app, memory_store, patched

REPORT = dict(WEEKLY, finding='', issues=[])
MONDAY = datetime(2026, 9, 28, 5, 0, tzinfo=timezone.utc)


class TryLineTests(unittest.TestCase):
    def test_only_a_known_name_is_taken(self):
        self.assertEqual(try_line.chosen('record'), ('feature', 'record', 0))
        self.assertEqual(try_line.chosen('fact:notice:4'), ('fact', 'notice', 4))
        self.assertEqual(try_line.chosen('fact:languages:5:de'), ('fact', 'languages', 5, 'de'))
        for bad in ('fact:notice:4:de', 'fact:languages:5:xx', '', 'Record', 'fact:notice', 'fact:shoe:4', 'fact:notice:4000', 'record\n<b>hi</b>', 'https://evil.example'):
            self.assertIsNone(try_line.chosen(bad), bad)

    def test_every_name_has_its_words_and_place_in_every_language(self):
        picks = [('feature', name, 0) for name in try_line.FEATURES] + [('fact', name, 2) for name in try_line.FACTS]
        picks += [('fact', 'languages', 2, code) for code in try_line.LANGUAGES]
        for pick in picks:
            message, name = insights.weekly_message(REPORT, '', pick), pick[1]
            view = try_line.FEATURES.get(name, 'jobs')
            for locale in notification_language.LOCALES:
                shown, _ = notification_language.projection(message, locale=locale)
                last = shown.split('\n\n')[-1].split('\n')
                self.assertEqual(len(last), 3, (locale, name))
                self.assertIn(f'href="https://www.jobadabra.top/open?view={view}"', last[2])
                self.assertNotIn('{', shown)

    def test_the_line_comes_last_and_nothing_is_added_without_a_name(self):
        self.assertTrue(insights.weekly_message(REPORT, '', try_line.chosen('fact:notice:4')).endswith(
            '<b>Add your notice period once</b>\n4 forms asked for it. Every later form uses your answer.\n<a href="https://www.jobadabra.top/open?view=jobs">Open</a>'))
        self.assertIn('<b>Add your languages once</b>\nGerman: 5 jobs ask for it. Every later form uses your answer.', insights.weekly_message(REPORT, '', try_line.chosen('fact:languages:5:de')))
        self.assertNotIn('tried', insights.weekly_message(REPORT))

    def sent(self, value, send=True):
        out, sent = io.StringIO(), []
        with patched(), mock.patch.dict(os.environ, {'JOBADABRA_TRY': value}), contextlib.redirect_stdout(out):
            insights.run(None, memory_store([app('p1', 'Screening', '2026-09-20')], []), 'claude-sonnet-5-5',
                         send=(lambda text, markup: sent.append(text)) if send else None, now=MONDAY, client=FakeClient(WEEKLY), stats={})
        return out.getvalue(), sent

    @OWED
    def test_the_run_says_it_was_sent_only_when_it_was(self):
        out, sent = self.sent('record')
        self.assertIn('Weekly line sent: record', out)
        self.assertIn('One thing you haven&#x27;t tried', sent[0])
        self.assertNotIn(try_line.SENT, self.sent('')[0])
        self.assertNotIn(try_line.SENT, self.sent('record', send=False)[0])


if __name__ == '__main__':
    unittest.main()
