"""Guard: privacy — what a kit's answers rest on (the person's own lines) reaches this computer's private file and never the kit that is saved (it may be a Notion page)."""
import json
import os
import stat
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from src.ai import kit, kit_origins

LINE = 'Notice period: MARK two months'
JOB = {'title': 'SRE', 'company': 'Acme', 'location': 'Zurich', 'url': 'https://jobs.example.com/acme/1', 'description': 'Run Kubernetes.'}


def drafted(**extra):
    base = {'needs_review': False, 'category': 'normal', 'declares': 'none', 'start_date': ''}
    return {'eligible': True, 'eligibility_note': '', 'cover_letter': 'Hello\n\nAlex', 'highlights': ['a', 'b', 'c'], 'check_before_sending': [], 'permit_asks': [], **extra,
            'answers': [{**base, 'field': 'q1', 'question': 'Notice period', 'answer': '2 months', 'fact': 'notice_period', 'source': LINE},
                        {**base, 'field': 'q2', 'question': 'Why us?', 'answer': 'The work.', 'fact': 'none', 'source': ''}]}


def client():
    reply = types.SimpleNamespace(stop_reason='end_turn', usage=types.SimpleNamespace(), content=[types.SimpleNamespace(type='text', text=json.dumps(drafted()))])
    return types.SimpleNamespace(messages=types.SimpleNamespace(create=lambda **_: reply))


class KitOrigins(unittest.TestCase):
    def draft(self, path):
        with mock.patch.dict(os.environ, {'JOBADABRA_KIT_ORIGINS_FILE': path}):
            return kit.draft(client(), 'm-1', JOB, 'profile', 'answers', [])[0]

    def test_the_kit_that_is_saved_holds_neither_fact_nor_line_with_or_without_the_file(self):
        with tempfile.TemporaryDirectory() as folder:
            for path in ('', str(Path(folder) / 'kits.jsonl')):
                made = self.draft(path)
                self.assertNotIn('MARK', json.dumps(made))
                self.assertNotIn('MARK', kit.kit_markdown(JOB, made, [], 'm-1'))
                self.assertTrue(all('fact' not in item and 'source' not in item for item in made['answers']))

    def test_the_private_file_holds_one_line_a_kit(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'kits.jsonl'
            self.draft(str(path))
            self.draft(str(path))
            kits = [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines()]
            self.assertEqual([len(kits), kits[0]['url'], kits[0]['model']], [2, JOB['url'], 'm-1'])
            self.assertEqual([(a['fact'], a['quote']) for a in kits[0]['answers']], [('notice_period', LINE), ('none', '')])
            if os.name != 'nt':
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)

    def test_an_answer_our_own_rule_replaced_does_not_keep_the_drafts_line(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'kits.jsonl'
            made = drafted()
            taken = kit_origins.take(made)
            made['answers'][0]['answer'] = '3 months'
            with mock.patch.dict(os.environ, {'JOBADABRA_KIT_ORIGINS_FILE': str(path)}):
                kit_origins.keep(taken, JOB['url'], 'm-1', 'x')
            first = json.loads(path.read_text(encoding='utf-8'))['answers'][0]
            self.assertEqual([first['fact'], first['quote'], first['note']], ['', '', 'set by the work permit rules, not by the AI'])

    def test_a_file_that_cannot_be_written_never_fails_the_kit(self):
        self.assertEqual(self.draft('/no/such/folder/kits.jsonl')['answers'][0]['answer'], '2 months')

    def test_the_facts_are_the_pages_own_list(self):
        page = Path(__file__).resolve().parents[3].joinpath('app-core/src/answer-facts.js').read_text(encoding='utf-8')
        listed = page.split('export const FACT_KEYS = [')[1].split(']')[0]
        self.assertEqual({word.strip().strip("'") for word in listed.replace('\n', ' ').split(',')} - {'drafted_kit'}, set(kit_origins.FACTS))


if __name__ == '__main__':
    unittest.main()
