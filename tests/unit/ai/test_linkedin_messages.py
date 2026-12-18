"""LinkedIn messages read directly (src/ai/linkedin_messages.py) go through the Gmail check's own classification: a recruiter's message is a
"Recruiter outreach" lead with the whole text and a link to the conversation; the same message is one item whether it came by the direct
read or by LinkedIn's notification mail (src/ai/linkedin_ledger.py); the first read only notes what is there; no message text is printed."""
from datetime import datetime, timedelta, timezone
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src.ai import linkedin_ledger, linkedin_messages, mail
from src.stores import memory
from tests.mail_fakes import FakeGoogle, email

READ_AT = datetime(2026, 12, 15, 13, 40, tzinfo=timezone.utc)
SINCE = READ_AT - timedelta(hours=3)
PITCH = ('Hi Sam, I am hiring a Platform Engineer for Zeta in Zurich, hybrid, CHF 140k.\n'
         'The team runs Kubernetes on bare metal; the second paragraph LinkedIn\'s mail never shows: SECRET-TAIL-7781.')
LEAD = {'is_opportunity': True, 'title': 'Platform Engineer', 'company': 'Zeta', 'client': '', 'location': 'Zurich', 'work_mode': 'Hybrid',
        'salary': 'CHF 140k', 'contract': '', 'recruiter_name': 'Jane Doe', 'recruiter_email': '', 'recruiter_company': '', 'in_house': True,
        'platform': 'LinkedIn', 'job_url': '', 'summary': 'Platform Engineer at Zeta', 'owner_agreed': False}


class Client:
    """The AI: the classifier's answers, then the lead's reading; every request kept (to see what text it was given)."""
    def __init__(self, *answers):
        self.answers, self.calls, self.messages = list(answers), [], self

    def create(self, **params):
        self.calls.append(params)
        text = json.dumps(self.answers.pop(0))
        return SimpleNamespace(stop_reason='end_turn', content=[SimpleNamespace(type='text', text=text)],
                               usage=SimpleNamespace(input_tokens=10, output_tokens=10, cache_read_input_tokens=0, cache_creation_input_tokens=0))


def outreach(index=0):
    return {'results': [{'index': index, 'not_hiring': False, 'relevant': True, 'application': -1, 'company': 'Zeta', 'role': 'Platform Engineer',
                         'kind': 'Recruiter outreach', 'interview_at': '', 'interview_zone': '', 'summary': 'Platform Engineer at Zeta', 'feedback': ''}]}


def payload(messages, baseline=False, thread='2-ZjQ5abc', name='Jane Doe'):
    return {'readAt': READ_AT.isoformat(), 'since': SINCE.isoformat(), 'baseline': baseline,
            'conversations': [{'thread': thread, 'url': f'https://www.linkedin.com/messaging/thread/{thread}/', 'name': name, 'messages': messages}]}


class LinkedinMessagesTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.ledger = Path(self.tmp.name) / 'linkedin-messages.json'
        self.s = memory.open_store({})

    def tearDown(self):
        self.tmp.cleanup()

    def read(self, data, client):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            lines, counts = linkedin_messages.run(self.s, data, client=client, stats={}, now=READ_AT, ledger_path=self.ledger)
        return lines, counts, out.getvalue()

    def test_a_recruiters_message_is_a_lead_with_the_whole_text_and_the_conversation(self):
        client = Client(outreach(), LEAD)
        msgs = [{'id': 'urn:1', 'from': 'Sam Me', 'text': 'Hello', 'mine': True}, {'id': 'urn:2', 'from': 'Jane Doe', 'text': PITCH, 'mine': False}]
        lines, counts, printed = self.read(payload(msgs), client)
        self.assertEqual(counts, {'handled': 1, 'pending': 0, 'items': 1})
        [job] = self.s.applications.list()
        self.assertEqual(job['url'], 'https://www.linkedin.com/messaging/thread/2-ZjQ5abc/')
        self.assertEqual(job['source'], 'LinkedIn')
        self.assertIn('SECRET-TAIL-7781', client.calls[0]['messages'][0]['content'], 'the classifier reads the whole message')
        self.assertNotIn('Hello', client.calls[0]['messages'][0]['content'], 'your own message is not theirs')
        [event] = self.s.events.list(app_id=job['id'])
        self.assertEqual(event['source'], 'LinkedIn')
        self.assertTrue(event['source_id'].startswith('li:2-ZjQ5abc:'))
        self.assertNotIn('SECRET-TAIL-7781', printed, 'no message text in the output')
        self.assertTrue(lines)
        # The same read again (the app's cursor lost): nothing new, nothing asked.
        _, counts, _ = self.read(payload(msgs), Client())
        self.assertEqual(counts['items'], 0)

    def test_the_first_read_notes_what_is_there_and_asks_nothing(self):
        msgs = [{'id': 'urn:2', 'from': 'Jane Doe', 'text': PITCH, 'mine': False}]
        _, counts, _ = self.read(payload(msgs, baseline=True), Client())
        self.assertEqual(counts['items'], 0)
        self.assertEqual(self.s.applications.list(), [])
        _, counts, _ = self.read(payload(msgs), Client())
        self.assertEqual(counts['items'], 0, 'a message the first read saw is never classified later')

    def test_a_message_the_gmail_check_had_is_not_a_second_item(self):
        state = {'seen': []}
        mail_one = email('g1', 'Jane Doe sent you a message', date=(SINCE + timedelta(minutes=20)).isoformat(), sender='Jane Doe <messages-noreply@linkedin.com>',
                         body=f'Jane Doe: {PITCH} https://www.linkedin.com/messaging/thread/2-ZjQ5abc/?trk=eml')
        kept = linkedin_ledger.from_gmail([mail_one], state, now=READ_AT, path=self.ledger)
        self.assertEqual(kept, [mail_one], 'the direct read never worked: Gmail takes it')
        _, counts, _ = self.read(payload([{'id': 'urn:2', 'from': 'Jane Doe', 'text': PITCH, 'mine': False}]), Client())
        self.assertEqual(counts['items'], 0)

    def test_gmail_match_only_suppresses_one_message_in_a_batch(self):
        state = {'seen': []}
        mail_one = email('g1', 'Jane Doe sent you a message', date=(SINCE + timedelta(minutes=20)).isoformat(),
                         sender='Jane Doe <messages-noreply@linkedin.com>',
                         body=f'Jane Doe: {PITCH} https://www.linkedin.com/messaging/thread/2-ZjQ5abc/?trk=eml')
        linkedin_ledger.from_gmail([mail_one], state, now=READ_AT, path=self.ledger)
        client = Client(outreach(), LEAD)
        messages = [{'id': id_, 'from': 'Jane Doe', 'text': PITCH, 'mine': False} for id_ in ('urn:2', 'urn:3')]
        _, counts, _ = self.read(payload(messages), client)
        self.assertEqual(counts['handled'], 1)
        self.assertEqual(client.calls[0]['messages'][0]['content'].count(PITCH), 1)

    def test_gmail_preview_does_not_hide_a_distinct_reply_in_the_same_thread(self):
        state = {'seen': []}
        mail_one = email('g1', 'Jane Doe sent you a message', date=(SINCE + timedelta(minutes=20)).isoformat(),
                         sender='Jane Doe <messages-noreply@linkedin.com>',
                         body='Jane Doe: Hi Sam, I am hiring a Platform… https://www.linkedin.com/messaging/thread/2-ZjQ5abc/?trk=eml')
        linkedin_ledger.from_gmail([mail_one], state, now=READ_AT, path=self.ledger)
        reply = 'Hi Sam, I am hiring a Platform Engineer again. Are you free next Monday?'
        client = Client(outreach(), LEAD)
        _, counts, _ = self.read(payload([{'id': 'urn:3', 'from': 'Jane Doe', 'text': reply, 'mine': False}]), client)
        self.assertEqual(counts['handled'], 1)
        self.assertIn(reply, client.calls[0]['messages'][0]['content'])

    def test_a_notification_mail_of_a_message_read_directly_is_skipped_and_marked_seen(self):
        self.read(payload([{'id': 'urn:2', 'from': 'Jane Doe', 'text': PITCH, 'mine': False}]), Client(outreach(), LEAD))
        state = {'seen': []}
        mail_one = email('g2', 'Jane sent you a message', date=(SINCE + timedelta(minutes=30)).isoformat(), sender='"Jane Doe via LinkedIn" <messages-noreply@linkedin.com>')
        other = email('g3', 'Your application at Acme')
        with contextlib.redirect_stderr(io.StringIO()):
            kept = linkedin_ledger.from_gmail([mail_one, other], state, now=READ_AT + timedelta(hours=5), path=self.ledger)
        self.assertEqual(kept, [other])
        self.assertEqual(state['seen'], ['g2'])

    def test_while_the_direct_read_works_a_fresh_notification_mail_waits_unseen(self):
        self.read(payload([], baseline=True), Client())
        state = {'seen': []}
        fresh = email('g4', 'Bob sent you a message', date=(READ_AT + timedelta(minutes=10)).isoformat(), sender='Bob Roe <messages-noreply@linkedin.com>')
        self.assertEqual(linkedin_ledger.from_gmail([fresh], state, now=READ_AT + timedelta(minutes=20), path=self.ledger), [])
        self.assertEqual(state['seen'], [], 'not seen: if the direct read fails, the next Gmail check takes it')
        # The direct read stopped working (no good read for longer than FRESH_S): Gmail is the backup again.
        later = READ_AT + timedelta(seconds=linkedin_ledger.FRESH_S + 60)
        self.assertEqual(linkedin_ledger.from_gmail([fresh], state, now=later, path=self.ledger), [fresh])

    def test_the_gmail_check_runs_its_linkedin_mail_through_the_ledger(self):
        # The wiring: mail.run's pass reads the ledger (here: a message read directly), so the AI is never asked about its mail.
        self.read(payload([{'id': 'urn:2', 'from': 'Jane Doe', 'text': PITCH, 'mine': False}]), Client(outreach(), LEAD))
        google = FakeGoogle([email('g5', 'Jane sent you a message', date=(SINCE + timedelta(minutes=30)).isoformat(), sender='Jane Doe <messages-noreply@linkedin.com>')])
        client = Client()
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):   # the ledger beside the check's state, as in the app
            mail.run(None, google, client=client, days=2, calendar=False, now=READ_AT + timedelta(hours=5), state_path=self.ledger.with_name('mail-state.json'), stats={}, stores=self.s)
        self.assertEqual([c for c in client.calls if 'Jane' in json.dumps(c.get('messages'))], [])

    def test_names_match_in_any_case_or_accent(self):
        self.assertEqual(linkedin_ledger.name_key('Zoë  MÜLLER'), linkedin_ledger.name_key('zoe muller'))
        self.assertEqual(linkedin_ledger.mail_sender({'from': '"Zoë Müller via LinkedIn" <messages-noreply@linkedin.com>'}), 'zoe muller')


if __name__ == '__main__':
    unittest.main()
