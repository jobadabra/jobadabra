"""The Done and Dismiss buttons under Telegram's "Your focus" message: who gets a row, what each press carries, and the words in the person's language. Made-up rows; nothing is sent."""
import io
import json
import re
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src import focus, focus_cards  # noqa: E402
from src import notification_cards as cards  # noqa: E402

PAGE = '3e562be8-fd86-81af-9a4d-d8732964fd94'
BARE = PAGE.replace('-', '')


def item(kind='reply', page=PAGE, company='Birch Bank'):
    return {'kind': kind, 'page_id': page, 'company': company, 'priority': 1, 'waited': {}}


class Buttons(unittest.TestCase):
    def keyboard(self, *items):
        return focus_cards.buttons(cards.raw('card'), [(each, focus._who(each)) for each in items])[1]

    def test_each_person_waiting_gets_done_and_dismiss(self):
        self.assertEqual(self.keyboard(item(), item('book')), {'inline_keyboard': [[
            {'text': 'Done · Birch Bank', 'callback_data': f'fdone:{BARE}'}, {'text': 'Dismiss · Birch Bank', 'callback_data': f'fdrop:{BARE}'}]] * 2})

    def test_only_an_offer_asks_before_it_is_dismissed(self):
        self.assertEqual([self.keyboard(item(kind))['inline_keyboard'][0][1]['callback_data'].split(':')[0] for kind in ('offer', 'book', 'reply')], ['fask', 'fdrop', 'fdrop'])

    def test_feedback_gets_its_own_presses_that_leave_the_rejected_stage_alone(self):
        ask, review = self.keyboard(item('feedback'), item('feedback_review'))['inline_keyboard']
        self.assertEqual([button['callback_data'] for button in ask], [f'freq:{BARE}', f'fskip:{BARE}'])
        self.assertEqual([button['callback_data'] for button in review], [f'frev:{BARE}'], 'reading it is the only way out: nothing to dismiss')

    def test_callbacks_fit_telegram_and_a_row_needs_an_application(self):
        rows = self.keyboard(item('offer', company='A very long company name that never ends ' * 3))['inline_keyboard']
        self.assertTrue(all(len(button['callback_data'].encode()) <= 64 for row in rows for button in row))
        self.assertLess(len(rows[0][0]['text']), 45)
        self.assertIsNone(self.keyboard(item(page='')))
        self.assertIn('A recruiter', self.keyboard(item(company=''))['inline_keyboard'][0][0]['text'])

    def test_every_button_is_one_the_bot_answers(self):
        """The bot's own pattern (app-core/src/focus-buttons.js PRESS) reads each button of each kind."""
        source = (Path(focus_cards.__file__).parents[1] / 'app-core' / 'src' / 'focus-buttons.js').read_text(encoding='utf-8')
        answered = re.compile(re.search(r'PRESS = /(.+)/;', source).group(1))
        for kind in ('reply', *focus_cards.PRESSES):
            for button in self.keyboard(item(kind))['inline_keyboard'][0]:
                self.assertRegex(button['callback_data'], answered)
                self.assertLessEqual(len(button['callback_data'].encode()), 64)

    def test_the_buttons_speak_the_persons_language_and_keep_their_callbacks(self):
        message, markup = focus_cards.buttons(cards.raw('card'), [(item(), 'Birch Bank'), (item(company=''), '')])
        self.assertEqual(cards.delivery(message, markup, locale='en'), {})
        german = cards.delivery(message, markup, locale='de')['display_reply_markup']['inline_keyboard']
        self.assertEqual(german[0][0], {'text': 'Fertig · Birch Bank', 'callback_data': f'fdone:{BARE}'})
        self.assertNotIn('A recruiter', german[1][0]['text'])

    def test_the_reminder_is_sent_with_at_most_three_rows_and_none_for_old_messages(self):
        data = {'today': {'applied': 0, 'target': 0}, 'items': [*[item() for _ in range(4)], item('still')]}
        sent = []
        with tempfile.TemporaryDirectory() as folder, mock.patch('src.stores.open_stores'), mock.patch('src.focus.load', return_value=data), mock.patch('src.features.disabled', return_value=False), \
                mock.patch('src.focus._last_sent_file', return_value=Path(folder) / 'last.json'), mock.patch('src.focus.telegram.credentials', return_value=('t', '1')), \
                mock.patch('src.focus.telegram.deliver', side_effect=lambda *args, **kwargs: sent.append(args) or {}), redirect_stdout(io.StringIO()) as out:
            focus.main(['remind', '--send'])
        self.assertEqual(len(sent[0][3]['inline_keyboard']), 3)
        self.assertIn('text', json.loads(out.getvalue()))

    def test_feedback_items_on_the_card_get_their_buttons(self):
        data = {'today': {'applied': 0, 'target': 0}, 'items': [item(), item('feedback'), item('feedback_wait'), item('feedback_review')]}
        self.assertEqual([each['kind'] for each in focus._answerable(data['items'])], ['reply', 'feedback', 'feedback_review'])

    def test_done_on_telegram_is_in_focus_history_like_done_in_the_app(self):
        from datetime import datetime, timezone
        from src.stores import memory, rules
        stores = memory.open_store()
        app, _ = rules.mark(stores, {'url': 'https://jobs.example/1', 'title': 'Analyst', 'company': 'Birch Bank'}, 'Screening')
        now = datetime.now(timezone.utc).isoformat()  # clock: relative history lists the last 90 days
        stores.events.add(app['id'], 'Replied', now, source='Telegram', note='You answered')
        stores.events.add(app['id'], 'Feedback reviewed', now, source='Telegram')
        stores.events.add(app['id'], 'Screening', now, source='Telegram')
        self.assertEqual({entry['kind'] for entry in focus.history(stores)}, {'Replied', 'Feedback reviewed'})


if __name__ == '__main__':
    unittest.main()
