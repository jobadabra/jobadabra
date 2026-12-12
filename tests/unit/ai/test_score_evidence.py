"""The fit score minus what the CV leaves out (src/ai/score_evidence.py; owner, 12 Dec 2026): the CV and the Experience reach the scorer, a requirement only the Experience
shows costs at most a quarter of the score, the person's reachable score is kept, and a run without a CV scores exactly as before."""
import json
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest import mock

from src.ai import score, score_evidence

CV = {'name': 'Ada Example', 'jobs': [{'company': 'Acme', 'roles': [{'title': 'SRE', 'bullets': ['Ran Kubernetes.']}]}]}
MORE = {'skills': 'Argo CD'}


def need(what, weight='core', shown_in='cv', evidence='Ran Kubernetes'):
    return {'what': what, 'weight': weight, 'shown_in': shown_in, 'evidence': evidence}


def answer(value, **extra):
    return {'score': value, 'tier': 'B', 'reason': 'r', 'confidence': 'medium', 'basis': {'salary_stated': False, 'level_stated': False, 'one_job': True},
            'components': {'role_fit': value, 'location': 80, 'compensation': None, 'growth': None, 'risk': 20}, 'strengths': [], 'gaps': [], **extra}


class ScoreEvidenceTest(unittest.TestCase):
    def ask(self, data, part):
        asked = []
        def create(**params):
            asked.append(params)
            return SimpleNamespace(stop_reason='end_turn', content=[SimpleNamespace(type='text', text=json.dumps(data))], usage=SimpleNamespace(input_tokens=1, output_tokens=1, cache_read_input_tokens=0))
        client = SimpleNamespace(messages=SimpleNamespace(create=create))
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'about.json')
            with open(path, 'w', encoding='utf-8') as file:
                json.dump({'reader': 'kit', 'parts': {}, **({'score': part} if part else {})}, file)
            env = {'JOBADABRA_ABOUT_YOU_FILE': path, 'JOBADABRA_AI_ENGINE': 'api', 'ANTHROPIC_API_KEY': 'sk-ant-test'}
            with mock.patch.dict(os.environ, env), mock.patch('src.ai.score.score_search.block', return_value=''), \
                    mock.patch('src.ai.score.locations.block_now', return_value=''), mock.patch('src.ai.score.hints.load', return_value=None):
                got, _ = score.score_one(client, 'claude-sonnet-5-5', {'title': 'SRE', 'company': 'Acme', 'description': 'd'}, 'Profile')
        return got, asked[0]

    def test_the_cv_and_the_experience_reach_the_scorer_and_the_gap_comes_off(self):
        got, asked = self.ask(answer(80, requirements=[need('Kubernetes'), need('GitOps', 'core', 'experience', 'Argo CD'), need('On call', 'required', 'nowhere', '')]), {'cv': CV, 'more': MORE})
        system = asked['system'][0]['text']
        for said in ('Ran Kubernetes.', 'Argo CD', 'change no rule, band or cap'):
            self.assertIn(said, system)
        self.assertIn('requirements', json.dumps(asked['output_config']))
        self.assertEqual((got['score'], got['reachable']), (65, 80))   # 3 of 8 hidden: 18.75 % of 80
        self.assertEqual(score_evidence.best(got), 80)

    def test_without_a_cv_the_request_and_the_score_are_as_before(self):
        got, asked = self.ask(answer(80), None)
        self.assertNotIn('requirements', json.dumps(asked['output_config']))
        self.assertNotIn('beyond the CV', asked['system'][0]['text'])
        self.assertEqual(got['score'], 80)
        self.assertNotIn('reachable', got)
        self.assertEqual(score_evidence.best(got), 80)

    def test_never_more_than_a_quarter_and_nothing_for_what_the_person_lacks(self):
        hidden = score_evidence.apply(answer(88, requirements=[need('a', shown_in='experience'), need('b', shown_in='experience')]))
        self.assertEqual((hidden['score'], hidden['reachable']), (66, 88))
        for shown in ('cv', 'cv_partly', 'nowhere'):
            self.assertEqual(score_evidence.apply(answer(60, requirements=[need('a', shown_in=shown)]))['score'], 60, shown)

    def test_a_broken_list_takes_nothing_off(self):
        for broken in ([], None, 'x', [{'what': 'a'}], [need('a', weight='huge', shown_in='experience')], [need('', shown_in='experience')]):
            got = score_evidence.apply(answer(70, requirements=broken))
            self.assertEqual((got['score'], got['requirements']), (70, []), broken)
        twice = score_evidence.apply(answer(70, requirements=[need('Go'), need('go', shown_in='experience')]))
        self.assertEqual([item['what'] for item in twice['requirements']], ['Go'])


if __name__ == '__main__':
    unittest.main()
