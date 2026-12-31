"""The hosted run's kit inputs (src/hosted_kit.py): kits are drafted only when the person's prepare inputs arrived, from the same inputs as on the Mac, and nothing of
them is pushed back with the run's state. Guard: privacy — without it the answers and CV facts would be kept in the state, or drafted with an AI the person did not choose."""
import io
import json
import os
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src import hosted_kit, hosted_run
from src.ai import kit

INPUTS = {'version': 1, 'ai': {'kind': 'api'}, 'about': {'kit': {'parts': {'cv': {'name': 'Ada Example'}}, 'lacked': []}}, 'letterStyle': {'lines': ['Short sentences']}}
GIVEN = {'inputs': INPUTS, 'answers': '- Notice period: 1 month'}


class HostedKit(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)

    def test_with_inputs_the_kit_reads_the_same_three_things_and_at_most_three_fit_70_are_drafted(self):
        hosted_kit.take(self.folder, GIVEN)
        env, args = hosted_kit.of(self.folder)
        self.assertEqual(args, ['--auto-kit-max', '3', '--auto-kit-min-score', '70'])
        with mock.patch.dict(os.environ, env):
            self.assertEqual(kit.about_you(), ('{"name": "Ada Example"}', []))
            stores = mock.Mock()
            stores.texts.get.return_value = 'the stored answers'
            self.assertEqual(kit.standard_answers(stores), '- Notice period: 1 month\n\n## Cover letter style\n- Short sentences')

    def test_without_usable_inputs_no_kit_is_drafted_and_earlier_files_are_gone(self):
        other = lambda **change: {**GIVEN, 'inputs': {**INPUTS, **change}}
        for given in (None, {}, {'inputs': INPUTS}, other(version=2), other(ai={'kind': 'cli'}), other(ai=None), other(about={}), {**GIVEN, 'answers': ' '}):
            hosted_kit.take(self.folder, GIVEN)
            hosted_kit.take(self.folder, given)
            self.assertEqual(hosted_kit.of(self.folder), ({}, []), given)

    def test_the_state_pushed_back_holds_none_of_the_inputs(self):
        (self.folder / 'data').mkdir()
        (self.folder / 'data' / 'kept.txt').write_text('a match')
        hosted_kit.take(self.folder, GIVEN)
        sent = []
        with mock.patch.object(hosted_run, '_call', lambda url, token, method='GET', data=None: sent.append(data)):
            hosted_run.push_state('https://site.example', 't', self.folder)
        with tarfile.open(fileobj=io.BytesIO(sent[0]), mode='r:gz') as tar:
            self.assertEqual(sorted(tar.getnames()), ['data', 'data/kept.txt'])

    def test_a_linkedin_job_gets_no_kit_on_our_servers(self):
        db = mock.MagicMock()
        db.execute.return_value = []
        jobs = [{'id': 1, 'url': 'https://www.linkedin.com/jobs/view/1', 'fit': {'score': 90}}, {'id': 2, 'url': 'https://jobs.example/2', 'fit': {'score': 80}}]
        env, _ = (hosted_kit.take(self.folder, GIVEN), hosted_kit.of(self.folder))[1]
        with mock.patch.dict(os.environ, env):
            self.assertEqual([j['id'] for j in kit.pending_for_auto(db, jobs, 70, 3)], [2])
        self.assertEqual([j['id'] for j in kit.pending_for_auto(db, jobs, 70, 3)], [1, 2])

    def test_it_reads_the_version_the_app_writes(self):
        written = (Path(__file__).resolve().parents[3] / 'desktop/lib/prepare-inputs.js').read_text(encoding='utf-8')
        self.assertIn(f'export const VERSION = {hosted_kit.VERSION};', written)

    def test_the_search_is_started_with_kits_only_when_the_config_brings_inputs(self):
        for prepare, expected in ((None, False), (GIVEN, True)):
            folder = self.folder / str(expected)
            folder.mkdir()
            config = {'search': {'role_keywords': ['sre']}, 'profile': 'P', 'cv': 'C', **({'prepare': prepare} if prepare else {})}

            def call(url, token, method='GET', data=None, config=config):
                if url.endswith('/config'):
                    return json.dumps(config).encode()
                return b'{}'

            started = []
            with mock.patch.object(hosted_run, '_call', call), mock.patch.object(hosted_run, 'pull_state', lambda *a: False), mock.patch.object(hosted_run, 'read_matches', lambda env: []), \
                    mock.patch.object(hosted_run, '_boards', lambda *a: None), mock.patch.object(hosted_run, 'read_mail', lambda *a: True), mock.patch.object(hosted_run, 'push_state', lambda *a: None), \
                    mock.patch.object(hosted_run.run_reason, 'watched', lambda command, env, timeout: (started.append((command, env)), (0, ''))[1]):
                hosted_run.run('https://site.example', 't', folder)
            command, env = started[0]
            self.assertEqual('JOBADABRA_ANSWERS_FILE' in env, expected)
            self.assertEqual(command[-4:] == ['--auto-kit-max', '3', '--auto-kit-min-score', '70'], expected)

    def test_a_kit_drafted_on_our_servers_holds_no_answer_to_a_private_question(self):
        reply = {'eligible': True, 'eligibility_note': '', 'cover_letter': 'Hello.', 'highlights': [], 'check_before_sending': [], 'permit_asks': [], 'answers': [
            dict(field=name, question=name, answer='Yes', needs_review=False, category=category, declares='none', start_date='', fact='', source='', **({} if private is None else {'private': private}))
            for name, category, private in (('notice', 'normal', False), ('gender', 'demographic', False), ('health', 'knockout', True), ('unsaid', 'normal', None))]}
        client = mock.Mock()
        client.messages.create.return_value = mock.Mock(stop_reason='end_turn', content=[mock.Mock(type='text', text=json.dumps(reply))], usage=None)
        job = {'title': 'Nurse', 'company': 'Acme', 'url': 'https://jobs.example/1', 'description': 'Care for people.'}
        env, _ = (hosted_kit.take(self.folder, GIVEN), hosted_kit.of(self.folder))[1]
        with mock.patch.dict(os.environ, env):
            drafted, _ = kit.draft(client, 'claude-haiku-4-5', job, 'profile', 'answers', [])
        self.assertEqual({item['field']: item['answer'] for item in drafted['answers']}, {'notice': 'Yes', 'gender': '', 'health': '', 'unsaid': ''})
        self.assertNotIn('private', drafted['answers'][0])
        self.assertIn('private', json.dumps(client.messages.create.call_args.kwargs['output_config']))
        with mock.patch.dict(os.environ, {'JOBADABRA_ANSWERS_FILE': ''}):   # on the person's computer nothing changes
            reply['answers'] = [{k: v for k, v in item.items() if k != 'private'} for item in reply['answers']]
            client.messages.create.return_value.content[0].text = json.dumps(reply)
            local, _ = kit.draft(client, 'claude-haiku-4-5', job, 'profile', 'answers', [])
        self.assertEqual({item['answer'] for item in local['answers']}, {'Yes'})
        self.assertNotIn('private', json.dumps(client.messages.create.call_args.kwargs['output_config']))


if __name__ == '__main__':
    unittest.main()
