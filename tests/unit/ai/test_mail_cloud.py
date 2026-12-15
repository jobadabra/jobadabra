"""Gmail on Always on (src/ai/mail_cloud.py, src/sources/gmail_truto.py GmailHosted, src/hosted_run.py read_mail): the cloud reads only job mail through the site's
relay with its run token, skips what the Mac handled, and posts decisions only (never a mail's text, not in a decision, a line, or an error); the Mac applies them through
the Gmail check's own step with no AI, marks them seen, and never applies one twice. Owner, 15 Dec 2026: "Build it as designed (Recommended)"."""
import contextlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
import unittest.mock
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src import hosted_run
from src.ai import mail_cloud
from src.sources.gmail_truto import GmailHosted, TrutoRefused
from src.stores import memory

SECRET = 'MAIL-BODY-SECRET-4410'
NOW = datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc)
PITCH = {'id': '18c0ffee0000abcd', 'from': 'Ana Recruiter <ana@huxley.com>', 'subject': 'A Platform Engineer role at Zeta', 'date': '2026-12-15T09:00:00+00:00',
         'body': f'Hi Sam, Zeta is hiring a Platform Engineer. {SECRET}'}
OLD = {**PITCH, 'id': 'aaaabbbbccccdddd', 'subject': 'Already handled on the Mac'}
OUTREACH = {'index': 0, 'not_hiring': False, 'relevant': True, 'application': -1, 'company': 'Zeta', 'role': 'Platform Engineer', 'kind': 'Recruiter outreach',
            'interview_at': '', 'interview_zone': '', 'summary': 'Zeta pitches a Platform Engineer role ' + 'x' * 200, 'feedback': f'quoted: {SECRET}'}
LEAD = {'is_opportunity': True, 'title': 'Platform Engineer', 'company': 'Zeta', 'client': '', 'location': 'Zurich', 'work_mode': 'Hybrid', 'salary': '', 'contract': '',
        'recruiter_name': 'Ana', 'recruiter_email': 'ana@huxley.com', 'recruiter_company': 'Huxley', 'in_house': False, 'platform': 'Email', 'job_url': '',
        'summary': 'Platform Engineer at Zeta', 'owner_agreed': False}


class Reader:
    def __init__(self, emails):
        self.emails, self.queries = {e['id']: e for e in emails}, []

    def search(self, query, limit=50):
        self.queries.append(query)
        return list(self.emails)

    def message(self, message_id):
        return self.emails[message_id]


class Client:
    def __init__(self, *answers):
        self.answers, self.calls, self.messages = list(answers), [], self

    def create(self, **params):
        self.calls.append(params)
        answer = self.answers.pop(0)
        return SimpleNamespace(stop_reason='end_turn', content=[SimpleNamespace(type='text', text=answer if isinstance(answer, str) else json.dumps(answer))],   # a str: the AI's raw text
                               usage=SimpleNamespace(input_tokens=1, output_tokens=1, cache_read_input_tokens=0, cache_creation_input_tokens=0))


class MailCloudTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.state = Path(self.tmp.name) / 'mail-state.json'
        self.s = memory.open_store({})

    def tearDown(self):
        self.tmp.cleanup()

    def test_the_cloud_reads_only_job_mail_skips_what_the_mac_handled_and_posts_no_text(self):
        reader, client = Reader([PITCH, OLD]), Client({'results': [OUTREACH]}, LEAD)
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            decisions = mail_cloud.cloud(reader, client, seen=[OLD['id']])
        self.assertEqual([d['id'] for d in decisions], [PITCH['id']])
        self.assertNotIn(SECRET, json.dumps(decisions), 'no mail text leaves the cloud run')
        self.assertNotIn(SECRET, out.getvalue())
        self.assertEqual(len(decisions[0]['summary']), 120)
        self.assertEqual(decisions[0]['lead']['title'], 'Platform Engineer')
        self.assertNotIn('feedback', decisions[0])
        self.assertTrue(all('from:' in q for q in reader.queries), 'only the Gmail check\'s own job-mail searches, never the inbox at large')
        self.assertIn(SECRET, client.calls[0]['messages'][0]['content'], 'the text is read to classify (and only there)')

    def test_the_mac_applies_a_decision_with_no_ai_once_and_marks_it_seen(self):
        decision = mail_cloud.decision_of(PITCH, OUTREACH, LEAD)
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            lines, done = mail_cloud.apply(self.s, [decision], state_path=self.state, now=NOW, stats={})
        self.assertEqual(done, [PITCH['id']])
        [job] = self.s.applications.list()
        self.assertIn('Platform Engineer', job['title'])
        self.assertTrue(lines)
        self.assertIn(PITCH['id'], json.loads(self.state.read_text())['seen'], 'the Mac\'s own Gmail check never reads it again')
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            _, again = mail_cloud.apply(self.s, [decision], state_path=self.state, now=NOW, stats={})
        self.assertEqual(again, [PITCH['id']], 'already seen: done, and nothing new')
        self.assertEqual(len(self.s.applications.list()), 1)

    def test_a_fresh_linkedin_mail_waits_for_the_direct_read_while_it_works(self):
        from src.ai import linkedin_ledger
        ledger = self.state.with_name(linkedin_ledger.LEDGER.name)
        ledger.write_text(json.dumps({'ok_at': NOW.isoformat(), 'seen': [], 'items': []}))
        mail = {**PITCH, 'id': '1234abcd5678ef90', 'from': 'Jane Doe <messages-noreply@linkedin.com>', 'date': NOW.isoformat()}
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            _, done = mail_cloud.apply(self.s, [mail_cloud.decision_of(mail, OUTREACH, LEAD)], state_path=self.state, now=NOW, stats={})
        self.assertEqual(done, [], 'not done: it stays on the site for a later pull')

    def test_the_relay_reader_sends_the_run_token_never_a_tenant_and_stops_when_switched_off(self):
        calls = []
        def fetch(method, url, headers=None, body=None):
            calls.append((method, url, headers, body))
            return (404, {'ok': False, 'off': True}) if len(calls) > 1 else (200, {'result': [{'id': 'abcdabcdabcdabcd'}], 'next_cursor': None})
        reader = GmailHosted('https://site.example', 'HR1.run-token', fetch=fetch)
        self.assertEqual(reader.search('newer_than:3d from:lever.co'), ['abcdabcdabcdabcd'])
        method, url, headers, body = calls[0]
        self.assertEqual((method, url, headers), ('POST', 'https://site.example/api/hosted/gmail/read', {'Authorization': 'Bearer HR1.run-token'}))
        self.assertEqual(set(body), {'path', 'params'})
        with self.assertRaises(TrutoRefused) as refused:
            reader.search('x')
        self.assertEqual(refused.exception.code, 'off')
        self.assertNotIn('run-token', repr(reader))

    def test_the_cloud_run_runs_the_gmail_pass_after_the_search_and_a_failure_never_changes_the_result(self):
        seen = []
        def runner(args, **options):
            seen.append(args)
            raise subprocess.TimeoutExpired(args, 1, output=SECRET)
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            self.assertFalse(hosted_run.read_mail({}, 'https://site.example', runner=runner))
        self.assertEqual(seen[0][1:4], ['-m', 'src.ai.mail_cloud', 'cloud'])
        self.assertNotIn(SECRET, err.getvalue(), 'the pass\'s output is never repeated')


    def test_a_recruiter_email_whose_lead_could_not_be_read_is_never_lost(self):
        # In the cloud: no decision, so it stays unread for the next read.
        failing = Client({'results': [OUTREACH]}, 'not the schema')   # the lead's reading comes back unreadable
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(mail_cloud.cloud(Reader([PITCH]), failing, seen=[]), [])
        # On the Mac, a pitch that comes without its lead (an older run) is asked in Focus, never marked seen and dropped.
        decision = mail_cloud.decision_of(PITCH, OUTREACH)
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            _, done = mail_cloud.apply(self.s, [decision], state_path=self.state, now=NOW, stats={})
        self.assertEqual(done, [PITCH['id']])
        [question] = self.s.events.list(source_id=PITCH['id'])
        self.assertTrue(question['needs_you'], 'asked in Focus')

    def test_a_post_the_site_refused_is_a_failure_and_says_no_mail(self):
        calls = []
        def fetch(method, url, headers=None, body=None):
            calls.append((method, url))
            return (200, {'ok': True, 'on': True, 'seen': []}) if method == 'GET' else (500, {})
        out, err = io.StringIO(), io.StringIO()
        with unittest.mock.patch.object(mail_cloud, '_fetch', fetch), unittest.mock.patch.object(mail_cloud, 'cloud', lambda *a, **k: [mail_cloud.decision_of(PITCH, OUTREACH, LEAD)]), \
                unittest.mock.patch.dict('os.environ', {'JOBADABRA_RUN_TOKEN': 'HR1.t'}), unittest.mock.patch('src.ai.engine.client', lambda **k: None), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = mail_cloud.main(['cloud', '--site', 'https://site.example'])
        self.assertEqual(code, 1)
        self.assertIn('not kept', err.getvalue())
        self.assertNotIn(SECRET, out.getvalue() + err.getvalue())
        self.assertNotIn('new email(s) decided', out.getvalue())


    def test_an_email_the_ai_left_out_of_its_answer_gets_no_decision(self):
        other = {**PITCH, 'id': '9999aaaabbbbcccc', 'subject': 'Your interview at Zeta', 'date': '2026-12-15T10:00:00+00:00'}
        client = Client({'results': [OUTREACH]}, LEAD)   # an answer for item 0 only: item 1 is missing
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            decisions = mail_cloud.cloud(Reader([PITCH, other]), client, seen=[])
        self.assertEqual([d['id'] for d in decisions], [PITCH['id']], 'the one left out stays unread for the next run')


if __name__ == '__main__':
    unittest.main()
