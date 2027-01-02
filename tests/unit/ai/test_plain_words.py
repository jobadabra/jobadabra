"""No mark of a moved Profile's stored Markdown reaches what a person reads or sends: the kit's letter and answers, a rejection's review (src/ai/plain_words.py).
The AI is given the stored text as before: each score is tied to it. A fake AI that copies the marks; fictional data."""
import json
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from src.ai import insights, interviews_ai, kit, rejection
from src.ai.plain_words import clean, words
from src.stores.notion_blocks import _escape

PROFILE = '# Me\n- English: C1 \\[language\\]\n- [a@b.c](mailto:a@b.c)'
SAID = 'My English is C1 \\[language\\]. Write to [a@b.c](mailto:a@b.c).'
CLEAN = 'My English is C1 [language]. Write to a@b.c.'
JOB = {'title': 'Carpenter', 'company': 'Acme', 'url': 'https://example.com/job', 'description': 'Build stairs.'}
USAGE = SimpleNamespace(input_tokens=1, output_tokens=1, cache_read_input_tokens=0, cache_creation_input_tokens=0)


class Copies:
    """An AI client that answers with `value` and keeps what it was asked."""
    def __init__(self, value):
        self.value, self.asked, self.messages = value, [], self

    def create(self, **params):
        self.asked.append(params)
        return SimpleNamespace(stop_reason='end_turn', content=[SimpleNamespace(type='text', text=json.dumps(self.value))], usage=USAGE)


# What someone wrote with a backslash of its own.
OWN = ('C:\\Users\\ana\\.ssh', '\\\\server\\share', '^\\d+\\.\\d+\\s\\[a-z\\]', '\\[ E = mc^2 \\]', 'a \\\\ b', 'printf("\\*")', '[a@b.c](mailto:z@b.c)')


class PlainWordsTests(unittest.TestCase):
    def test_the_words_of_a_stored_text(self):
        for stored, read in ((SAID, CLEAN), ('[my work](https://example.org/w)', '[my work](https://example.org/w)'), ('[example.org](https://example.org/)', 'example.org'),
                             ('**bold**, 1\\. first', '**bold**, 1. first'), ('', '')):
            with self.subTest(stored=stored):
                self.assertEqual(words(stored), read)

    def test_only_what_was_copied_from_the_given_text_is_undone(self):
        self.assertEqual(clean({'a': [SAID, 3, None, True]}, PROFILE), {'a': [CLEAN, 3, None, True]})
        self.assertEqual(clean('Level (C1 \\[language\\]), then a@b.c', PROFILE), 'Level (C1 [language]), then a@b.c')
        self.assertEqual(clean(SAID, '# Me\n- Carpenter', None, ''), SAID, 'not in the given text: not ours')
        for text in OWN:
            with self.subTest(text=text):
                self.assertEqual(clean(f'I use {text} daily', PROFILE), f'I use {text} daily')

    def test_a_backslash_of_the_persons_own_stays_whether_their_profile_was_moved_or_not(self):
        for text in OWN[:3]:
            with self.subTest(text=text):
                self.assertEqual(clean(f'I use {text} daily', f'- Tools: {text}'), f'I use {text} daily', 'typed, never moved')
        moved = _escape(OWN[0])
        self.assertEqual(clean(f'I use {moved} daily and {OWN[0]}', f'- Tools: {moved}'), f'I use {OWN[0]} daily and {OWN[0]}', 'moved: as it was typed')

    def test_a_kit_has_no_mark_of_the_profile_it_was_written_from(self):
        said = {'eligible': True, 'eligibility_note': SAID, 'cover_letter': f'{SAID}\n\n{SAID}', 'highlights': [SAID], 'check_before_sending': [SAID],
                'answers': [{'field': 'q\\[1\\]', 'question': 'Level \\[CEFR\\]', 'answer': SAID, 'needs_review': False, 'category': 'normal',
                             'fact': 'languages', 'source': 'English: C1 \\[language\\]'}]}
        ai = Copies(said)
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        origins = Path(folder.name) / 'origins.jsonl'
        with mock.patch.dict(os.environ, {'JOBADABRA_KIT_ORIGINS_FILE': str(origins)}):
            drafted, _ = kit.draft(ai, 'm', JOB, PROFILE, PROFILE, [])
        self.assertEqual(drafted['cover_letter'], f'{CLEAN}\n\n{CLEAN}')
        self.assertEqual((drafted['highlights'], drafted['check_before_sending'], drafted['eligibility_note']), ([CLEAN], [CLEAN], CLEAN))
        answer = drafted['answers'][0]
        self.assertEqual((answer['field'], answer['question'], answer['answer']), ('q\\[1\\]', 'Level \\[CEFR\\]', CLEAN))
        kept = json.loads(origins.read_text(encoding='utf-8'))['answers'][0]
        self.assertEqual((kept['answer'], kept['quote'], kept.get('note')), (CLEAN, 'English: C1 [language]', None), 'cleaning is not taken for a changed answer')
        self.assertIn(PROFILE, ai.asked[0]['system'][0]['text'], 'the AI is given the stored text, which the scores are tied to')

    def test_a_review_has_none(self):
        result, _ = rejection.analyse(Copies({'verdict': 'Unclear', 'summary': SAID, 'evidence': [SAID], 'improve': [SAID]}), 'm', PROFILE, 'The job')
        self.assertNotIn('\\', json.dumps(result).replace('\\n', ''))
        self.assertNotIn('mailto:', json.dumps(result))

    def test_an_interview_review_and_an_insight_have_none(self):
        self.assertEqual(interviews_ai.analyse(Copies({'summary': SAID}), 'm', PROFILE, [], '', 'We talked.')[0], {'summary': CLEAN})
        self.assertEqual(insights.generate(Copies({'title': SAID}), 'm', PROFILE, {})[0], {'title': CLEAN})


if __name__ == '__main__':
    unittest.main()
