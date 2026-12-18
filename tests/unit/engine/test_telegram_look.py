"""Guard: data — every Telegram message the engine writes keeps the one look the owner approved (19 Dec 2026, via coordinator 27: "Yes, build it"): one emoji and a bold
title, no emoji at the start of other lines, only <b> and <a> markup and balanced, no system id. The app's own messages: desktop/test/unit/main/tg-text.test.js; the
title/company/places cases are shared with lib/tg-text.js (desktop/test/fixtures/tg-text-cases.json). Made-up data only."""
import json
import re
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

from src import digest, focus, notification_cards as cards, notification_language, scout, store as job_store, tgcard
from src.ai import insights, insights_text

CASES = json.loads((Path(__file__).resolve().parents[3] / 'desktop/test/fixtures/tg-text-cases.json').read_text(encoding='utf-8'))
EMOJI = re.compile('^[\U0001F300-\U0001FAFF\u2600-\u27BF]')


def problems(text):
    """The rules of the one look, as a list of what is wrong (empty = fine)."""
    found, lines = [], text.split('\n')
    if not re.match(r'^[\U0001F300-\U0001FAFF\u2600-\u27BF]\uFE0F? <b>[^<]+</b>$', lines[0]):
        found.append(f'the first line is one emoji and a bold title: {lines[0]}')
    for line in lines[1:]:
        if EMOJI.match(re.sub('<[^>]+>', '', line).strip()):
            found.append(f'a line starts with an emoji: {line}')
    tags = re.findall(r'</?([a-z]+)[^>]*>', text)
    found += [f'markup <{name}>' for name in set(tags) - {'b', 'a'}]
    for name in ('b', 'a'):
        if len(re.findall(f'<{name}[ >]', text)) != len(re.findall(f'</{name}>', text)):
            found.append(f'unbalanced <{name}>')
    if re.search(r'[\w-]+\.[\w.-]*_\d', text):
        found.append('a system id')
    return found


class SharedCases(unittest.TestCase):
    def test_a_title_a_company_and_places_read_the_same_as_in_the_app(self):
        for given, want in CASES['shortTitle']:
            self.assertEqual(tgcard.short_title(given), want, given)
        for given, want in CASES['company']:
            self.assertEqual(tgcard.company(given), want, given)
        for given, want in CASES['places']:
            self.assertEqual(tgcard.places(given), want, given)


class EveryKind(unittest.TestCase):
    def kinds(self):
        jobs = [{'id': str(i), 'title': f'Site Reliability Engineer, Platform Infrastructure and Tooling {i}', 'company': 'contoso', 'url': f'https://example.test/{i}',
                 'location': place} for i, place in enumerate(['Zurich', 'Amsterdam, Netherlands; Berlin, Germany; Remote', 'Toronto'], 1)]
        with tempfile.TemporaryDirectory() as tmp, job_store.connect(Path(tmp) / 'jobs.sqlite') as db:
            job_store.import_watch_report(db, {'jobs': jobs})
            page = digest.format_digest(db)
        insight = insights.message({'basis': 'Both', 'sample_size': 113, 'headline': 'Go is missing from your profile', 'evidence': ['42 of 113 eligible jobs ask for Go'],
                                    'action': 'Add Go to your profile if you have used it', 'confidence': 'High', 'category': 'Skills'})
        weekly = insights_text.weekly_message({'headline': 'Quiet week: 1 sent', 'finding': '1 of 12 answered', 'summary': 'A long paragraph. ' * 10,
                                               'worked': ['Recruiters: 1 lead'], 'change': ['Send the 38 prepared applications'], 'focus': 'Apply within 3 days'}, 'https://example.test/report')
        reminder = focus.reminder_card({'today': {'applied': 0, 'target': 20}, 'items': [
            {'kind': 'reply', 'company': 'Contoso', 'page_id': 'a' * 32, 'priority': 1}, {'kind': 'feedback_review', 'company': 'Fabrikam', 'page_id': 'b' * 32, 'priority': 2}]},
            now=datetime(2026, 12, 19, 9, tzinfo=timezone.utc))
        found = scout.telegram_summary({'checked': 2, 'first_time': 2, 'left': 0, 'harvested': 0, 'queued': 4, 'total_feeds': 30, 'ideas': None},
                                       [({'name': 'Contoso', 'tier': ''}, {'status': 'found', 'quality': 80, 'ats': 'lever', 'stats': {'relevant': 3, 'preferred': 1, 'places': ['Zurich']}})])
        return {'digest': page, 'insight': insight, 'weekly': weekly, 'focus': reminder, 'scout': found}

    def test_every_message_the_engine_writes_has_the_one_look_in_every_language(self):
        for kind, message in self.kinds().items():
            for locale in notification_language.LOCALES:
                text = str(message) if isinstance(message, str) and not hasattr(message, 'presentation') else cards.shown(message, locale=locale)
                self.assertEqual(problems(text), [], f'{locale} {kind}:\n{text}')

    def test_the_digest_says_each_group_once_with_its_count_and_a_job_in_three_lines(self):
        page = self.kinds()['digest']
        self.assertIn('<b>New in your places (1)</b>\n<b>1. ', page)
        self.assertIn('<b>New elsewhere (2)</b>\n<b>2. ', page)
        self.assertIn('Contoso · Amsterdam +2', page, 'the company capitalised; many places are the first and a count')
        self.assertNotIn('Fit:', page)

    def test_the_weekly_message_has_no_long_paragraph(self):
        self.assertNotIn('A long paragraph.', cards.shown(self.kinds()['weekly']))

    def test_the_check_catches_each_thing_the_chat_export_showed(self):
        self.assertTrue(problems('<b>1 reply waiting · 8 questions</b>'))
        self.assertTrue(problems('✈️ <b>Job digest</b>\n\n📍 <b>In your preferred locations</b>'))
        self.assertTrue(problems('📋 <b>Your day</b>\n• fa-errt-prod1.ocs.CX_1'))
        self.assertTrue(problems('💡 <b>Insight</b>\n<i>quiet</i>'))


if __name__ == '__main__':
    unittest.main()
