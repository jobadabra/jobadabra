"""The score after Tailor CV (src/ai/score_tailored.py, src/desktop_tailored.py; owner, 12 Dec 2026): the gain is only what the tailored CV now shows, the first score is kept,
it reaches this Mac's scores and the person's store, and both stores keep the list whole."""
import json
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest import mock

from src import desktop_tailored, store
from src.ai import score, score_evidence, score_tailored
from src.stores import memory

URL = 'https://jobs.example/1'


def need(what, shown_in, weight='core'):
    return {'what': what, 'weight': weight, 'shown_in': shown_in, 'evidence': 'a quote' if shown_in != 'nowhere' else ''}


def scored(fit=80):
    return score_evidence.apply({'score': fit, 'requirements': [need('Kubernetes', 'cv'), need('GitOps', 'experience'), need('Go', 'nowhere', 'nice')]})


def client(states):
    said = {'shown': [{'number': at, 'in_cv': state, 'evidence': 'now here'} for at, state in states.items()]}
    create = mock.Mock(return_value=SimpleNamespace(stop_reason='end_turn', content=[SimpleNamespace(type='text', text=json.dumps(said))], usage=SimpleNamespace(input_tokens=1, output_tokens=1)))
    return SimpleNamespace(messages=SimpleNamespace(create=create))


class ScoreTailoredTest(unittest.TestCase):
    def test_tailoring_wins_back_what_the_cv_left_out_and_keeps_the_first_score(self):
        first = scored()
        after, _ = score_tailored.apply(client({1: 'cv', 2: 'cv', 3: 'no'}), 'm', first, 'the tailored CV')
        self.assertEqual((after['before'], after['score'], after['reachable']), (first['score'], 80, 80))
        self.assertLess(first['score'], 80)
        self.assertEqual([item['shown_in'] for item in after['requirements']], ['cv', 'cv', 'nowhere'])
        again, _ = score_tailored.apply(client({1: 'cv', 2: 'cv', 3: 'no'}), 'm', after, 'tailored again')
        self.assertEqual(again['before'], first['score'])   # Tailor again: still compared with the main CV

    def test_a_thing_the_tailored_cv_dropped_costs_again_and_a_missing_answer_changes_nothing(self):
        first = scored()
        dropped, _ = score_tailored.apply(client({1: 'no', 2: 'cv'}), 'm', first, 'cv')
        self.assertEqual([item['shown_in'] for item in dropped['requirements']], ['experience', 'cv', 'nowhere'])
        same, _ = score_tailored.apply(client({}), 'm', first, 'cv')
        self.assertEqual(same['score'], first['score'])

    def test_no_list_or_no_tailored_cv_asks_no_ai(self):
        ai = client({})
        for data, cv in (({'score': 70}, 'cv'), (scored(), '')):
            self.assertEqual(score_tailored.apply(ai, 'm', data, cv), (data, None))
        ai.messages.create.assert_not_called()

    def test_a_failed_check_keeps_the_score_already_made(self):
        first, broken = scored(), mock.Mock()
        for failure in (RuntimeError('stopped with max_tokens'), ValueError('not json')):
            broken.messages.create.side_effect = failure
            self.assertEqual(score_tailored.kept(broken, 'm', first, 'cv'), (first, None))

    def test_the_list_survives_a_text_column_whole(self):
        kept = score_evidence.shown(scored())
        self.assertEqual(score_evidence.unpack(score_evidence.pack(kept)), kept)
        long = {'reachable': 90, 'before': None, 'requirements': [{**need('x' * 110 + str(at), 'experience'), 'evidence': 'é"' * 150} for at in range(10)]}
        line = score_evidence.pack(long)
        self.assertLessEqual(len(line), 2000)
        self.assertEqual(len(score_evidence.unpack(line)['requirements']), 10)
        for bad in ('', None, '{', '[]', '{"reachable": 1}'):
            self.assertIsNone(score_evidence.unpack(bad))

    def test_the_command_writes_both_copies(self):
        data = scored()
        stores = memory.open_store()
        stores.matches.upsert({'url': URL, 'title': 'SRE', 'company': 'Acme', 'fit': data['score'], 'fit_detail': {'strengths': 's', 'gaps': 'g', 'parts': {}, 'evidence': score_evidence.shown(data)}})
        with tempfile.TemporaryDirectory() as folder:
            about = os.path.join(folder, 'about.json')
            with open(about, 'w', encoding='utf-8') as file:
                json.dump({'score': {'cv': {'skills': 'k'}, 'tailored': {URL + '/': {'skills': 'k, GitOps'}}}}, file)
            with store.connect(os.path.join(folder, 'jobs.db')) as db, mock.patch.dict(os.environ, {'JOBADABRA_ABOUT_YOU_FILE': about}):
                done = desktop_tailored.score_tailored_job(db, stores, URL, client({1: 'cv', 2: 'cv'}))
                self.assertEqual((done['scored'], done['fit'], done['evidence']['before']), (True, 80, data['score']))
                self.assertEqual(desktop_tailored.score_tailored_job(db, stores, 'https://jobs.example/other', client({})), {'scored': False})
        row = stores.matches.get(URL)
        self.assertEqual((row['fit'], row['fit_detail']['gaps'], row['fit_detail']['evidence']['before']), (80, 'g', data['score']))


if __name__ == '__main__':
    unittest.main()
