"""The Gmail check on a store without Notion (the memory store, as sqlite runs it): emails move jobs, a question is an event
on no job, your replies and calendar interviews are events, and a second check writes nothing twice. The Notion side of the
same check is tests/unit/ai/test_mail*.py on the fakes in tests/mail_fakes.py."""
from datetime import timedelta
import io
import sys
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src.ai import mail
from src.stores import memory
from tests.mail_fakes import NOW, FakeClient, FakeGoogle, MailCase, email, result


class MailOnTheMemoryStoreTests(MailCase):
    def setUp(self):
        super().setUp()
        self.s = memory.open_store({})
        self.acme = self.s.applications.create({'url': 'https://x.test/acme', 'title': 'Senior SRE', 'company': 'Acme',
                                                'contact': 'Ana · ana@acme.test', 'applied_on': '2026-09-20'}, 'Applied')

    def run_check(self, google, results, calendar=False):
        sent = []
        with mock.patch('sys.stderr', new_callable=io.StringIO):
            summary = mail.run(None, google, client=FakeClient(results), days=2, send=sent.append, calendar=calendar, now=NOW,
                               state_path=self.state, stats={}, stores=self.s)
        return summary, sent

    def test_a_rejection_moves_the_job_and_is_recorded_once(self):
        google = FakeGoogle([email('m1', 'Your application at Acme')])
        summary, sent = self.run_check(google, [[result(0, 0, 'Rejected')]])
        self.assertIn('1 update(s)', summary)
        self.assertEqual(self.s.applications.get('https://x.test/acme')['stage'], 'Rejected')
        [event] = self.s.events.list(source_id='m1')
        self.assertEqual((event['app_id'], event['kind'], event['source']), (self.acme['id'], 'Rejected', 'Gmail'))
        self.assertEqual(event['changes']['fields']['Stage'], ['Applied', 'Rejected'])
        self.assertEqual(event['changes']['subject'], 'Your application at Acme')
        self.assertNotIn('Notion', ' '.join(sent))  # a store without pages links nowhere
        self.run_check(FakeGoogle([email('m1', 'Your application at Acme')]), [])
        self.assertEqual(len(self.s.events.list(source_id='m1')), 1)

    def test_a_confirmed_application_nobody_marked_applied_gets_the_day_it_was_sent(self):
        # A285 (owner's app, 23 Dec 2026): the app could not save "Applied", the confirmation mail moved the job on, and with no
        # "Applied on" it left "Sent in the last 7 days" (desktop/renderer/pages/applying-page.js justSent) and every weekly count.
        zeta = self.s.applications.create({'url': 'https://x.test/zeta', 'title': 'SRE', 'company': 'Zeta'}, 'Applying')
        mail_on = email('m7', 'Thank you for applying to Zeta')
        self.run_check(FakeGoogle([mail_on]), [[result(0, 0, 'Confirmation received', company='Zeta')]])
        row = self.s.applications.get(zeta['url'])
        self.assertEqual((row['stage'], row['applied_on']), ('Confirmation received', mail_on['date'][:10]))
        self.assertEqual(self.s.applications.get(self.acme['url'])['applied_on'], '2026-09-20', 'a known day stays')

    def test_a_confirmed_application_left_without_its_day_gets_it_at_the_next_check(self):
        # The same bug's rows on installs that already have them: no hand repair.
        zeta = self.s.applications.create({'url': 'https://x.test/zeta', 'title': 'SRE', 'company': 'Zeta'}, 'Rejected')
        lead = self.s.applications.create({'url': 'https://x.test/lead', 'title': 'SRE', 'company': 'Lead'}, 'Screening')
        self.s.events.add(zeta['id'], 'Confirmation received', '2026-09-24T10:00:00+00:00', source='Gmail', source_id='c1')
        self.s.events.add(zeta['id'], 'Confirmation received', '2026-09-26T10:00:00+00:00', source='Gmail', source_id='c2')
        self.run_check(FakeGoogle([]), [])
        self.assertEqual(self.s.applications.get(zeta['url'])['applied_on'], '2026-09-24', 'the first confirmation')
        self.assertFalse(self.s.applications.get(lead['url']).get('applied_on'), 'a recruiter you talk to: never applied')

    def test_an_old_confirmed_application_keeps_its_stage_and_its_empty_day(self):
        # Owner's coordinator, 24 Dec 2026: a day given now would move old records to another week, or to "No response", unasked.
        old = self.s.applications.create({'url': 'https://x.test/old', 'title': 'SRE', 'company': 'Old'}, 'Confirmation received')
        self.s.events.add(old['id'], 'Confirmation received', (NOW - timedelta(days=60)).isoformat(), source='Gmail', source_id='c60')
        self.s.events.add(old['id'], 'Confirmation received', (NOW - timedelta(days=2)).isoformat(), source='Gmail', source_id='c2')
        self.run_check(FakeGoogle([]), [])
        row = self.s.applications.get(old['url'])
        self.assertEqual((row['stage'], row.get('applied_on') or ''), ('Confirmation received', ''))

    def test_an_email_about_no_known_job_is_a_question_on_no_job(self):
        google = FakeGoogle([email('m2', 'Thanks for applying to Zeta')])
        _, sent = self.run_check(google, [[result(0, -1, 'Confirmation received', company='Zeta')]])
        [question] = self.s.events.list(source_id='m2')
        self.assertEqual((question['app_id'], bool(question['needs_you'])), ('', True))
        self.assertEqual(question['changes']['subject'], 'Thanks for applying to Zeta')
        self.assertIn('Which job is this for?', sent[0])

    def test_your_reply_to_the_recruiter_is_a_replied_event(self):
        google = FakeGoogle([{**email('s1', 'Re: the role', sender='me@x.test'), 'to': 'Ana <ana@acme.test>', 'cc': '',
                              'labels': ['SENT']}])
        self.run_check(google, [[]])
        self.assertEqual([e['kind'] for e in self.s.events.list(app_id=self.acme['id'])], ['Replied'])

    def test_your_reply_with_a_copy_in_the_inbox_is_still_replied(self):
        # Why (5 Nov 2026, Google demo take 3): a copy of your own reply in the inbox (you cc'd yourself) was read as their
        # mail, so the job logged "Reply received" and Focus kept asking you to reply. Your sent mail is sent_pass's alone.
        class WithInbox(FakeGoogle):
            def snippet(self, message_id):
                e = self.emails[message_id]
                return {'id': message_id, 'from': e['from'], 'subject': e['subject'], 'snippet': e['body'][:80]}
        google = WithInbox([{**email('s1', 'Re: the role', sender='me@x.test', body='Hi Ana, happy to talk about the Acme role.'),
                             'to': 'Ana <ana@acme.test>', 'cc': 'me@x.test',
                             'labels': ['SENT', 'INBOX']}])
        # What the AI answered on the real copy: the inbox sort says job mail, the reading says a reply on Acme's job.
        client = FakeClient([[{'index': 0, 'job': True}], [result(0, 0, 'Reply received')]])
        with mock.patch('sys.stderr', new_callable=io.StringIO):
            mail.run(None, google, client=client, days=2, send=[].append, calendar=False, now=NOW, state_path=self.state,
                     stats={}, stores=self.s)
        self.assertEqual([e['kind'] for e in self.s.events.list(app_id=self.acme['id'])], ['Replied'])
        self.assertEqual(client.calls, [], 'the AI is never asked about your own sent mail')

    def test_a_calendar_interview_moves_the_job_and_sets_next_interview(self):
        start = NOW + timedelta(days=2)
        event = {'id': 'c1', 'summary': 'Acme interview', 'created': NOW.isoformat(), 'start': {'dateTime': start.isoformat()},
                 'end': {'dateTime': (start + timedelta(hours=1)).isoformat()}}
        self.run_check(FakeGoogle(events=[event]), [], calendar=True)
        job = self.s.applications.get('https://x.test/acme')
        self.assertEqual((job['stage'], job['next_interview']), ('Interview scheduled', start.isoformat()))
        [scheduled] = self.s.events.list(source_id='cal:c1')
        self.assertEqual(scheduled['interview_at'], start.isoformat())

    def test_the_employers_own_words_are_kept_on_the_job(self):
        quote = 'We went with a candidate who had more Postgres internals experience.'
        google = FakeGoogle([email('m3', 'Your application at Acme', body=f'Hi Sam, thank you. {quote} Best, Ana')])
        self.run_check(google, [[{**result(0, 0, 'Rejected'), 'feedback': quote}]])
        job = self.s.applications.get('https://x.test/acme')
        self.assertEqual((job['stage'], job['feedback_status']), ('Rejected', 'Received feedback'))
        self.assertIn(quote, job['employer_feedback'])
