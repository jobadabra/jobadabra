"""One job's kit drafted from the account's copy (src/hosted_prepare_kit.py), with a fake route and a fake AI. Invented person and job. Guard: privacy — without it a private
answer could be kept on our server, or an AI asked after the person took their yes back."""
import http.client
import io
import json
import os
import unittest
import urllib.error

from src import hosted_prepare_kit, paths

INPUTS = {'version': 1, 'ai': {'kind': 'cli'}, 'about': {'kit': {'parts': {'cv': {'name': 'Ada Example'}}}}, 'letterStyle': {'lines': ['Short sentences']},
          'work': '', 'search': '{}'}
JOB = {'url': 'https://jobs.example/1', 'title': 'Nurse', 'company': 'Contoso', 'location': 'Zurich', 'description': 'Wards and nights.', 'fit': 80}
ANSWER = {'field': '', 'question': '', 'answer': '', 'needs_review': False, 'category': 'normal', 'start_date': '', 'declares': 'none', 'private': False}


class World:
    def __init__(self, job=JOB, inputs=INPUTS, yes=True, answers='- Notice period: 1 month'):
        self.sent, self.asked, self.yes = [], [], yes
        self.copy = {'ok': True, 'inputs': inputs, 'job': job, 'profile': 'Ada is a nurse.', 'answers': answers}

    def send(self, body):
        self.sent.append(body)
        if body['action'] == 'read':
            return self.copy
        if body['action'] == 'ai':
            if not self.yes:
                return {'ok': False, 'error': 'no consent'}
            self.asked.append(body)
            reply = {'eligible': True, 'eligibility_note': '', 'cover_letter': 'I work on wards.', 'highlights': [], 'check_before_sending': [], 'permit_asks': [],
                     'answers': [{**ANSWER, 'question': 'Notice period?', 'answer': '1 month'}, {**ANSWER, 'question': 'Any health condition?', 'answer': 'Asthma', 'private': True}]}
            return {'ok': True, 'message': {'stop_reason': 'end_turn', 'content': [{'type': 'text', 'text': json.dumps(reply)}]}}
        return {'ok': True}

    def actions(self):
        return [body['action'] for body in self.sent]


class PrepareKit(unittest.TestCase):
    def test_the_kit_is_drafted_from_the_copy_and_kept_with_no_answer(self):
        config, env = paths.CONFIG, os.environ.get('JOBADABRA_ANSWERS_FILE')
        world = World()
        self.assertEqual(hosted_prepare_kit.run(world.send), {'ok': True})
        self.assertEqual(world.actions(), ['read', 'ai', 'keep'])   # the container ends the run, after the documents
        kept = world.sent[2]['kit']
        self.assertEqual([(a['question'], a['answer']) for a in kept['answers']], [('Notice period?', ''), ('Any health condition?', '')])
        self.assertEqual(kept['cover_letter'], 'I work on wards.')
        self.assertNotIn('Asthma', json.dumps(kept))
        self.assertEqual((world.asked[0]['step'], sorted(world.asked[0]['params'])), ('kit', ['max_tokens', 'messages', 'output_config', 'system']))
        system = json.dumps(world.asked[0]['params']['system'])
        self.assertIn('Short sentences', system)
        self.assertIn('private: true when', system)
        self.assertEqual((paths.CONFIG, os.environ.get('JOBADABRA_ANSWERS_FILE')), (config, env), 'nothing of the run stays in the process')

    def test_a_refused_ai_call_stops_and_nothing_is_kept(self):
        world = World(yes=False)
        self.assertEqual(hosted_prepare_kit.run(world.send), {'ok': False, 'error': 'no consent'})
        self.assertEqual(world.actions(), ['read', 'ai'])

    def test_no_posting_or_no_facts_asks_no_ai(self):
        for world, why in ((World(job={**JOB, 'description': ''}), 'no-posting'), (World(inputs=None), 'no-inputs'), (World(answers=''), 'no-inputs')):
            self.assertEqual(hosted_prepare_kit.run(world.send), {'ok': False, 'error': why})
            self.assertEqual((world.asked, world.actions()), ([], ['read']))

    def test_a_site_that_cannot_be_reached_is_said_as_such(self):
        def down(request, timeout):
            raise urllib.error.URLError('no route')

        def not_ours(request, timeout):
            return io.BytesIO(b'<html>')

        for opener in (down, not_ours):
            self.assertEqual(hosted_prepare_kit.sender('https://x', 't', opener)({'action': 'read'}), {'ok': False, 'error': 'site unreachable'})

    def test_a_refusal_whose_body_cannot_be_read_keeps_its_status(self):
        class Cut(io.BytesIO):
            def read(self, *args):
                raise http.client.IncompleteRead(b'')

        def refused(request, timeout):
            raise urllib.error.HTTPError(request.full_url, 429, 'slow down', {}, Cut())

        self.assertEqual(hosted_prepare_kit.sender('https://x', 't', refused)({'action': 'read'}), {'ok': False, 'error': 'site 429'})


if __name__ == '__main__':
    unittest.main()
