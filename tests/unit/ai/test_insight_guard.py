"""The daily insight is not said twice, carries only figures from the statistics, and never presents old posting facts as today's (30 Dec 2026).

Fails when src/ai/insight_guard.py or its use in src/ai/insights.py lets through what the owner saw: "Go and Prometheus" almost every day in other words,
"19%" beside a sample of 11 at "high" confidence, and figures from facts that stopped two months before. Fake AI only; fictional jobs."""
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from src import paths
from src.ai import insight_guard, insights
from src.stores import memory

NOW = datetime(2026, 9, 29, 5, 0, tzinfo=timezone.utc)   # a Tuesday: no weekly report
PROFILE = 'SRE with Kubernetes, AWS, Terraform and Python.'


def market(go_good=6, unread_good=0):
    """31 eligible jobs, 11 of them a good fit: Go in go_good of the good fits, Prometheus in 4, Rust in 2 of them and 4 others (19% of all 31)."""
    jobs, facts, fits = [], {}, {}
    for i in range(31 + unread_good):
        good = i < 11 or i >= 31
        jobs.append({'id': i, 'title': 'SRE', 'company': f'Example {i}', 'location': 'Zurich', 'first_seen_at': '2026-09-25T00:00:00+00:00'})
        fits[i] = {'score': 75 if good else 30, 'gaps': [], 'components': {k: 50 for k in ('role_fit', 'location', 'compensation', 'growth', 'risk')}}
        if i >= 31:
            continue
        techs = ['Kubernetes']
        techs += ['Go'] if i < go_good or 11 <= i < 15 else []
        techs += ['Prometheus'] if i < 4 else []
        techs += ['Rust'] if 9 <= i < 15 else []
        facts[i] = {'technologies': techs, 'languages': [], 'seniority': {'value': 'senior'}, 'work_mode': {'value': 'hybrid'},
                    'salary': {'stated': False, 'text': ''}, 'role_family': 'sre'}
    return jobs, facts, fits


def finding(headline, figures=(), **more):
    return {'skip': False, 'category': 'Skills', 'headline': headline, 'figures': list(figures), 'evidence': [], 'action': 'Add it to your Profile if you have it.',
            'confidence': 'high', 'basis': 'Market', 'sample_size': 11, **more}


GO = finding('Go comes up in most of your good fits and is not in your profile', ['good.tech.go', 'good.tech.prometheus'])
GO_ALONE = finding('Go comes up in your good fits and is not in your profile', ['good.tech.go'])
RUST = finding('Rust is wanted by some of your good fits', ['good.tech.rust'])


class Client:
    def __init__(self, *answers):
        self.answers, self.calls, self.messages = list(answers), [], self

    def create(self, **params):
        self.calls.append(params)
        answer = self.answers[min(len(self.calls), len(self.answers)) - 1]
        return SimpleNamespace(stop_reason='end_turn', content=[SimpleNamespace(type='text', text=json.dumps(answer))],
                               usage=SimpleNamespace(input_tokens=1, output_tokens=1, cache_read_input_tokens=0, cache_creation_input_tokens=0))


class Base(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        patch = mock.patch.object(paths, 'DATA', Path(folder.name))
        patch.start()
        self.addCleanup(patch.stop)
        self.stores = memory.open_store()
        self.stores.texts.set('profile', PROFILE)
        self.sent = []

    def day(self, client, days=0, jobs=None, force=False):
        listed, facts, fits = jobs or market()
        with mock.patch.multiple('src.ai.insights', store=mock.Mock(digest_jobs=lambda db, limit: [dict(j) for j in listed]),
                                 enrich=mock.Mock(load=lambda db: facts), score=mock.Mock(load=lambda db: fits)):
            return insights.run(None, self.stores, 'claude-sonnet-5-5', send=lambda text, keys: self.sent.append(text),
                                now=NOW + timedelta(days=days), client=client, force=force)

    def rows(self):
        return self.stores.insights.list()


# This week's report is already there, so a due day makes the daily insight.
@mock.patch('src.ai.insights._weekly_owed', new=lambda stores, today: False)
class RepeatTests(Base):
    def test_the_go_and_prometheus_streak_is_sent_once_whatever_the_wording(self):
        self.day(Client(GO))
        rewordings = [
            finding('Go and Prometheus are missing from your profile', ['good.tech.go']),
            finding('Golang is the gap to close this week', ['good.tech.rust']),
            finding('Go and Rust come up often and you list neither', ['good.tech.rust']),
            finding('The most wanted language is not on your CV', ['all.tech.go'], category='CV'),
            finding('A skill you do not list keeps coming up', ['good.tech.prometheus'], category='Role focus', subjects=['other']),
        ]
        for day, again in enumerate(rewordings, 1):
            client = Client(again)
            self.assertIn('nothing new today', self.day(client, day), again['headline'])
            self.assertEqual(len(client.calls), 2, 'one extra ask, no more')
        self.assertEqual((len(self.rows()), len(self.sent)), (1, 1))

    def test_an_old_row_without_stored_subjects_blocks_its_technologies(self):
        self.stores.insights.add({'day': '2026-09-20', 'category': 'Skills', 'title': 'Go and Prometheus are missing from your profile',
                                  'fields': {'action': 'Add Go projects to your CV.', 'feedback': ''}})
        self.assertIn('nothing new today', self.day(Client(GO)))
        self.assertEqual(self.sent, [])

    def test_the_model_is_told_what_is_taken_and_can_choose_another(self):
        self.day(Client(GO))
        client = Client(GO, RUST)
        self.assertIn('Insight sent', self.day(client, 1))
        asked = json.loads(client.calls[0]['messages'][0]['content'].split('\n', 1)[1])
        self.assertIn('tech:go', asked['blocked_subjects'])
        self.assertIn('good.tech.rust', asked['figures'])
        self.assertNotIn('good.tech.go', asked['figures'], 'what was said is not offered again')
        allowed = client.calls[0]['output_config']['format']['schema']['properties']['subjects']['items']['enum']
        self.assertIn('tech:rust', allowed)
        self.assertNotIn('tech:go', allowed)
        self.assertIn('your_last_answer_was_refused', client.calls[1]['messages'][0]['content'])
        self.assertIn('Rust in good-fit jobs: 2 of 11 (18%)', self.sent[-1])

    def test_it_returns_when_the_numbers_clearly_changed_or_after_thirty_days(self):
        self.day(Client(GO_ALONE))
        self.assertIn('nothing new', self.day(Client(GO_ALONE), 1, market(go_good=7)), '9 points and 1 job is not a clear change')
        self.assertIn('Insight sent', self.day(Client(GO_ALONE), 2, market(go_good=10)))
        self.assertIn('Insight sent', self.day(Client(GO_ALONE), 40, market(go_good=10)))

    def test_go_returning_does_not_bring_back_prometheus_whose_numbers_stood_still(self):
        self.day(Client(GO))
        self.assertIn('nothing new', self.day(Client(GO), 2, market(go_good=10)))
        self.assertIn('Insight sent', self.day(Client(GO_ALONE), 3, market(go_good=10)))

    def test_not_useful_does_not_come_back_however_the_numbers_move(self):
        self.day(Client(GO))
        [row] = self.rows()
        self.stores.insights.update(row['id'], {'fields': {**row['fields'], 'feedback': 'Not useful'}})
        self.assertIn('nothing new', self.day(Client(GO), 45, market(go_good=10)))

    def test_go_as_a_verb_is_not_the_language(self):
        self.day(Client(GO))
        self.assertIn('Insight sent', self.day(Client({**RUST, 'action': 'Go to Profile and add Rust.'}), 1))

    def test_a_day_with_nothing_new_is_asked_once_a_day(self):
        self.day(Client(GO))
        first, second = Client(GO), Client(GO)
        self.day(first, 1)
        self.assertEqual(self.day(second, 1), 'Insight: not due')
        self.assertEqual(second.calls, [])


@mock.patch('src.ai.insights._weekly_owed', new=lambda stores, today: False)
class NumberTests(Base):
    def test_19_percent_of_11_cannot_be_said(self):
        typed = {**GO, 'evidence': ['Rust appears in 19% of them', 'It is a common ask']}
        self.day(Client(typed))
        [row], [text] = self.rows(), self.sent
        self.assertNotIn('19%', text + row['fields']['evidence'])
        self.assertEqual(row['fields']['evidence'].split('\n'),
                         ['Go in good-fit jobs: 6 of 11 (55%)', 'Prometheus in good-fit jobs: 4 of 11 (36%)', 'It is a common ask'])
        self.assertEqual((row['fields']['sample_size'], row['fields']['confidence']), (11, 'medium'), 'a group of 11 is never "high"')

    def test_a_number_in_the_headline_sends_nothing(self):
        for wrong in ('Rust is in 19% of your best-fit jobs', 'Go is in 99% of jobs', 'Go is in 6 of 40 good-fit jobs', 'Go is in 40 good-fit jobs'):
            client = Client(finding(wrong, ['good.tech.go']))
            self.assertIn('nothing new', self.day(client, force=True), wrong)
            self.assertEqual(len(client.calls), 2)
        self.assertEqual((self.rows(), self.sent), ([], []))

    def test_an_unknown_or_malformed_id_is_asked_once_more_then_nothing(self):
        for figures in (['good.tech.cobol'], 'good.tech.go', [1, 2], []):
            client = Client({**GO, 'figures': figures})
            self.assertIn('nothing new', self.day(client, force=True), figures)
            self.assertEqual(len(client.calls), 2)
        self.assertEqual(self.sent, [])

    def test_the_sample_and_basis_come_from_the_named_figures(self):
        self.day(Client({**finding('Rust is asked for across eligible jobs', ['all.tech.rust']), 'basis': 'Both', 'sample_size': 999}))
        [row] = self.rows()
        self.assertEqual((row['fields']['sample_size'], row['fields']['basis'], row['fields']['confidence']), (31, 'Market', 'high'))

    def test_a_tiny_group_is_low_confidence(self):
        jobs, facts, fits = market()
        self.day(Client(finding('Prometheus is wanted', ['good.tech.prometheus'])), jobs=(jobs[:5], facts, fits))
        [row] = self.rows()
        self.assertEqual((row['fields']['sample_size'], row['fields']['confidence']), (5, 'low'))


def share(n, total):
    return f'{n}/{total} ({round(100 * n / total)}%)'


class EveryStatisticTests(unittest.TestCase):
    """Every kind of statistic the insight prompt receives has an id, and code writes its label, outcome and numbers."""
    MARKET = {'open_jobs': 200, 'with_ai_facts': 120, 'eligible': 80, 'language_blocked': 30, 'scored': 64, 'good_fit (score>=60)': 25,
              'near_miss (score 45-59)': 16, 'new_last_7_days': 50, 'salary_stated': share(12, 80),
              'by_region': {'Best places': {'open': 90, 'language_blocked': 18, 'eligible': 60, 'good_fit': 21}},
              'seniority_eligible': {'senior': 44}, 'role_family_eligible': {'sre': 36}, 'role_family_good_fit': {'sre': 17},
              'technologies_in_eligible_jobs': [{'tech': 'go', 'jobs': share(24, 80)}],
              'technologies_in_good_fit_jobs': [{'tech': 'go', 'jobs': share(14, 25)}]}
    DATA = {'applications': {'applications': 70, 'applied_last_7_days': 5, 'applied_last_30_days': 20, 'outcomes': {'rejected': 21, 'waiting': 40},
                             'interview_rate_of_decided': share(9, 30), 'reply_rate_of_all': share(33, 70),
                             'by_group': {'Channel': {'Referral': {'interview': 1, 'rejected': 7, 'waiting': 1, 'replied': 1, 'n': 10},
                                                      'unknown': {'interview': 1, 'n': 1}}},
                             'funnel': {'steps': [{'step': 'Applied', 'reached': 70, 'waiting': 40},
                                                  {'step': 'Screening', 'reached': 14, 'waiting': 2, 'decided': 30}]}},
            'interviews': {'interviews': 5, 'overall': {'positive': 2}, 'topics_asked': {'Kubernetes': 4}, 'topics_answered_weakly': {'Kubernetes': 3}}}
    # id -> (the line code writes, the sample it counts)
    TABLE = {
        'good.tech.go': ('Go in good-fit jobs: 14 of 25 (56%)', 25), 'all.tech.go': ('Go in eligible jobs: 24 of 80 (30%)', 80),
        'all.seniority.senior': ('Seniority senior among eligible jobs: 44 of 80 (55%)', 80),
        'all.role.sre': ('Role sre among eligible jobs: 36 of 80 (45%)', 80), 'good.role.sre': ('Role sre among good-fit jobs: 17 of 25 (68%)', 25),
        'region.best-places.eligible': ('Best places, jobs eligible: 60 of 90 (67%)', 90),
        'region.best-places.open': ('Jobs in Best places: 90 of 120 (75%)', 120),
        'jobs.salary': ('Eligible jobs that state a salary: 12 of 80 (15%)', 80), 'jobs.language': ('Jobs needing a language you lack: 30 of 120 (25%)', 120),
        'jobs.good_fit': ('Scored jobs that are a good fit: 25 of 64 (39%)', 64), 'jobs.new_week': ('Open jobs new in the last 7 days: 50 of 200 (25%)', 200),
        'jobs.open': ('Open jobs: 200', 200),
        'app.total': ('Applications sent: 70', 70), 'app.week': ('Applications sent in the last 7 days: 5 of 70 (7%)', 70),
        'app.month': ('Applications sent in the last 30 days: 20 of 70 (29%)', 70),
        'app.interview_rate': ('Decided applications that reached an interview: 9 of 30 (30%)', 30),
        'app.reply_rate': ('Applications that got an answer: 33 of 70 (47%)', 70),
        'app.outcome.rejected': ('Applications with the outcome rejected: 21 of 70 (30%)', 70),
        'app.channel.referral.interview': ('Channel Referral, applications that reached an interview: 1 of 10 (10%)', 10),
        'app.channel.referral.rejected': ('Channel Referral, applications that were rejected: 7 of 10 (70%)', 10),
        'app.channel.referral.answered': ('Channel Referral, applications that got an answer: 9 of 10 (90%)', 10),
        'app.channel.referral.rejected.decided': ('Channel Referral, decided applications that were rejected: 7 of 9 (78%)', 9),
        'funnel.screening.reached': ('Funnel, reached Screening, of the step before: 14 of 70 (20%)', 70),
        'funnel.screening.decided': ('Funnel, reached Screening, of those decided: 14 of 30 (47%)', 30),
        'iv.total': ('Interviews reviewed: 5', 5), 'iv.overall.positive': ('Interviews that went positive: 2 of 5 (40%)', 5),
        'iv.asked.kubernetes': ('Kubernetes came up in interviews: 4 of 5 (80%)', 5),
        'iv.weak.kubernetes': ('Kubernetes answered weakly, of all interviews: 3 of 5 (60%)', 5),
        'iv.weak_of_asked.kubernetes': ('Kubernetes answered weakly, of the interviews that asked it: 3 of 4 (75%)', 4),
    }

    def guard(self, history=()):
        return insight_guard.Guard(self.MARKET, self.DATA, list(history), NOW.date(), {})

    def test_every_kind_has_an_id_and_code_writes_its_label_and_numbers(self):
        for key, (line, sample) in self.TABLE.items():
            with self.subTest(key):
                answer = finding('A thing worth knowing', [key], category='Process', basis='Applications' if key.startswith(('app', 'iv', 'funnel')) else 'Market')
                guard = self.guard()
                self.assertEqual(guard.check(answer), [])
                saved = guard.settle(answer)
                self.assertEqual((saved['evidence'], saved['sample_size']), ([line], sample))
                self.assertEqual(saved['confidence'], 'high' if sample >= 30 else 'medium' if sample >= 10 else 'low')
                self.assertEqual(saved['basis'], 'Applications' if key.startswith(('app', 'iv', 'funnel')) else 'Market')

    def test_every_catalogue_kind_is_in_the_table_or_one_of_its_shapes(self):
        shape = lambda key: key.split('.')[0]
        self.assertEqual({shape(k) for k in self.guard().figures}, {shape(k) for k in self.TABLE})

    def test_wrong_numbers_a_wrong_outcome_or_an_unknown_id_are_refused(self):
        for headline, key in (('Referral: 7 of 10 reached an interview', 'app.channel.referral.rejected'), ('5 of 20 applications were sent', 'app.week'),
                              ('Referral: 70% reached an interview', 'app.channel.referral.rejected'), ('Kubernetes was weak in 4 of 5', 'iv.weak.kubernetes'),
                              ('A thing', 'app.channel.referral.ghosted'), ('A thing', 'app.channel.unknown.interview'), ('A thing', 'iv.weak.system-design')):
            with self.subTest(headline=headline, key=key):
                self.assertTrue(self.guard().check(finding(headline, [key], basis='Applications')))

    def test_an_earlier_insights_words_and_the_models_are_not_figures(self):
        guard = self.guard()
        saved = guard.settle(finding('Referrals work', ['app.channel.referral.rejected'], basis='Applications',
                                     evidence=['7 of 10 reached an interview', '97% of jobs', 'Ask for an introduction']))
        self.assertEqual(saved['evidence'], ['Channel Referral, applications that were rejected: 7 of 10 (70%)', 'Ask for an introduction'])

    def test_the_same_finding_is_not_said_twice_whatever_figure_it_names(self):
        for key, again in (('app.channel.referral.rejected', 'app.channel.referral.answered'), ('iv.weak.kubernetes', 'iv.asked.kubernetes')):
            first = self.guard().settle(finding('Worth knowing', [key], category='Process', basis='Applications'))
            said = {'day': '2026-09-28', 'category': 'Process', 'title': 'Worth knowing', 'fields': {'data': first['data']}}
            with self.subTest(key):
                self.assertTrue(any('repeat' in r for r in self.guard([said]).check(finding('In other words', [again], basis='Applications'))))


@mock.patch('src.ai.insights._weekly_owed', new=lambda stores, today: False)
class StaleFactsTests(Base):
    def test_facts_for_few_of_the_good_fits_are_not_todays_market(self):
        client = Client(GO)
        self.assertIn('nothing new', self.day(client, jobs=market(unread_good=30)))
        asked = json.loads(client.calls[0]['messages'][0]['content'].split('\n', 1)[1])
        self.assertNotIn('technologies_in_good_fit_jobs', asked['market'])
        self.assertEqual([k for k in asked['figures'] if '.tech.' in k], [])
        self.assertIn('11 of 41 good-fit jobs', asked['market']['market_note'])
        self.assertEqual(self.sent, [])


if __name__ == '__main__':
    unittest.main()
