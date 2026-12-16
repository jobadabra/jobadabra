"""The score after Tailor CV (src/ai/score_tailored.py, src/desktop_tailored.py; owner, 12 Dec 2026): the gain is only what the tailored CV now shows, the first score is kept,
it reaches this Mac's scores and the person's store, and both stores keep the list whole."""
import json
import os
import tempfile
import unittest
from types import SimpleNamespace
from unittest import mock

from src import desktop_tailored, digest, store
from src.ai import score, score_evidence, score_tailored
from src.stores import memory

URL = 'https://jobs.example/1'
PROFILE = '# Experience\nSRE, Kubernetes.'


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

    def test_a_need_the_main_cv_does_not_show_either_is_not_dropped(self):
        # 17 Dec 2026, owner's log 86 -> 78: "EU national" was shown by the profile's nationality, which no CV states; the tailored CV lost nothing.
        first = scored()
        answers = [{1: 'no'}, {1: 'no'}]   # the tailored CV, then the main CV asked about the one item only
        ai = client({})
        ai.messages.create.side_effect = [client(states).messages.create() for states in answers]
        after, usage = score_tailored.apply(ai, 'm', first, 'tailored', main='main')
        self.assertEqual(after['score'], first['score'])
        self.assertEqual(after['requirements'][0]['shown_in'], first['requirements'][0]['shown_in'])
        self.assertIn('main', ai.messages.create.call_args_list[1].kwargs['messages'][0]['content'])
        self.assertEqual((usage.input_tokens, usage.output_tokens), (2, 2), 'both checks are counted')

    def test_a_need_the_main_cv_shows_and_the_tailored_one_left_out_still_costs(self):
        first = scored()
        ai = client({})
        ai.messages.create.side_effect = [client(states).messages.create() for states in ({1: 'no'}, {1: 'cv'})]
        after, _ = score_tailored.apply(ai, 'm', first, 'tailored', main='main')
        self.assertEqual(after['requirements'][0]['shown_in'], 'experience')
        self.assertLess(after['score'], first['score'])

    def test_no_drop_asks_the_main_cv_nothing(self):
        ai = client({1: 'cv', 2: 'cv'})
        score_tailored.apply(ai, 'm', scored(), 'tailored', main='main')
        self.assertEqual(ai.messages.create.call_count, 1)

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


    def test_something_new_in_the_experience_scores_the_job_anew(self):
        """Why (owner, 12 Dec 2026, the AI box): a saved fact is about the person, so the fit itself is judged again; the small check alone could never raise it."""
        stores = memory.open_store()
        stores.matches.upsert({'url': URL, 'title': 'SRE', 'company': 'Acme', 'fit': 60, 'status': 'Open', 'fit_detail': {'strengths': '', 'gaps': 'g', 'parts': {}}})
        made = {**scored(), 'tier': 'A', 'components': {}, 'reason': 'r', 'strengths': [], 'gaps': [], 'confidence': 'high', 'before': 70, 'score': 88, 'reachable': 88}
        usage = SimpleNamespace(input_tokens=1, output_tokens=1)
        with tempfile.TemporaryDirectory() as folder, store.connect(os.path.join(folder, 'jobs.db')) as db:
            store.import_watch_report(db, {'jobs': [{'company': 'Acme', 'id': '1', 'title': 'SRE', 'location': 'Zurich', 'url': URL}]})
            db.execute("UPDATE jobs SET description='Run the platform.'")
            score.save(db, digest.eligible_jobs(db)[0][0], 'm', {'score': 60}, 'profile')
            with mock.patch.object(score, 'score_one', return_value=(made, usage)) as one:
                done = desktop_tailored.score_anew(db, stores, URL + '/', PROFILE, client=mock.Mock())
                self.assertEqual(one.call_count, 1)
                self.assertIsNone(desktop_tailored.score_anew(db, stores, 'https://jobs.example/other', PROFILE, client=mock.Mock()), 'a job not held here: the small check runs instead')
        self.assertEqual((done['fit'], done['evidence']['before']), (88, 70))
        row = stores.matches.get(URL)
        self.assertEqual((row['fit'], row['status'], row['title']), (88, 'Open', 'SRE'))


if __name__ == '__main__':
    unittest.main()
