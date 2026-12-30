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


def finding(headline, evidence=(), **more):
    return {'skip': False, 'category': 'Skills', 'headline': headline, 'evidence': list(evidence), 'action': 'Add it to your Profile if you have it.',
            'confidence': 'high', 'basis': 'Market', 'sample_size': 11, **more}


GO = finding('Go is in 55% of good-fit jobs and not in your profile', ['Go: 6/11 good-fit jobs (55%)', 'Prometheus: 4/11 good-fit jobs (36%)'])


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


class RepeatTests(Base):
    def test_the_go_and_prometheus_streak_is_sent_once_whatever_the_wording(self):
        self.day(Client(GO))
        rewordings = [
            finding('Go and Prometheus are missing from your profile', ['Go: 6/11 good-fit jobs (55%)']),
            finding('Golang is the gap to close this week'),
            finding('Go and Rust come up often and you list neither'),
            finding('The most wanted language is not on your CV', category='CV', subjects=['tech:go']),
            finding('A skill you do not list keeps coming up', ['Go: 6/11 good-fit jobs (55%)'], category='Role focus', subjects=['other']),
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
        rust = finding('Rust is in 18% of good-fit jobs', ['Rust: 2/11 good-fit jobs (18%)'])
        client = Client(GO, rust)
        self.assertIn('Insight sent', self.day(client, 1))
        content = client.calls[0]['messages'][0]['content']
        self.assertIn('tech:go', json.loads(content.split('\n', 1)[1])['blocked_subjects'])
        allowed = client.calls[0]['output_config']['format']['schema']['properties']['subjects']['items']['enum']
        self.assertIn('tech:rust', allowed)
        self.assertNotIn('tech:go', allowed)
        self.assertIn('your_last_answer_was_refused', client.calls[1]['messages'][0]['content'])
        self.assertIn('Rust is in 18%', self.sent[-1])

    def test_it_returns_when_the_numbers_clearly_changed_or_after_thirty_days(self):
        self.day(Client(GO))
        a_little = finding('Go is in 64% of good-fit jobs', ['Go: 7/11 good-fit jobs (64%)'])
        self.assertIn('nothing new', self.day(Client(a_little), 1, market(go_good=7)), '9 points and 1 job is not a clear change')
        much = finding('Go is now in 91% of good-fit jobs', ['Go: 10/11 good-fit jobs (91%)'])
        self.assertIn('Insight sent', self.day(Client(much), 2, market(go_good=10)))
        self.assertIn('Insight sent', self.day(Client(much), 40, market(go_good=10)))

    def test_not_useful_does_not_come_back_however_the_numbers_move(self):
        self.day(Client(GO))
        [row] = self.rows()
        self.stores.insights.update(row['id'], {'fields': {**row['fields'], 'feedback': 'Not useful'}})
        much = finding('Go is now in 91% of good-fit jobs', ['Go: 10/11 good-fit jobs (91%)'])
        self.assertIn('nothing new', self.day(Client(much), 45, market(go_good=10)))

    def test_go_as_a_verb_is_not_the_language(self):
        self.day(Client(GO))
        other = finding('Rust is in 18% of good-fit jobs', ['Rust: 2/11 good-fit jobs (18%)'], action='Go to Profile and add Rust.')
        self.assertIn('Insight sent', self.day(Client(other), 1))

    def test_a_day_with_nothing_new_is_asked_once_a_day(self):
        self.day(Client(GO))
        first, second = Client(GO), Client(GO)
        self.day(first, 1)
        self.assertEqual(self.day(second, 1), 'Insight: not due')
        self.assertEqual(second.calls, [])


class NumberTests(Base):
    RUST = finding('Go is in 55% of good-fit jobs', ['Go: 6/11 good-fit jobs (55%)', 'Rust appears in 19% of them'])

    def test_19_percent_of_11_is_never_sent(self):
        client = Client(self.RUST)
        self.day(client)
        self.assertEqual(len(client.calls), 2)
        [row], [text] = self.rows(), self.sent
        self.assertNotIn('19%', text + row['fields']['evidence'])
        self.assertIn('Go: 6/11', row['fields']['evidence'])
        self.assertEqual((row['fields']['sample_size'], row['fields']['confidence']), (11, 'medium'), 'a group of 11 is never "high"')

    def test_a_wrong_headline_number_sends_nothing(self):
        for wrong in (finding('Rust is in 19% of your best-fit jobs'), finding('Go is in 99% of jobs'), finding('Go is in 55% of 40 good-fit jobs')):
            self.assertIn('nothing new', self.day(Client(wrong), force=True), wrong['headline'])
        self.assertEqual((self.rows(), self.sent), ([], []))

    def test_the_sample_is_the_group_the_figures_count_not_the_models(self):
        self.day(Client(finding('Rust is in 19% of eligible jobs', ['Rust: 6/31 eligible jobs (19%)'])))
        [row] = self.rows()
        self.assertEqual((row['fields']['sample_size'], row['fields']['confidence']), (31, 'high'))

    def test_a_tiny_group_is_low_confidence(self):
        jobs, facts, fits = market()
        few = (jobs[:5], facts, fits)
        self.day(Client(finding('Prometheus is in 80% of good-fit jobs', ['Prometheus: 4/5 good-fit jobs (80%)'])), jobs=few)
        [row] = self.rows()
        self.assertEqual((row['fields']['sample_size'], row['fields']['confidence']), (5, 'low'))


class ApplicationSampleTests(unittest.TestCase):
    """100 applications, 2 of them through a referral: a finding about those 2 counts 2, not 100."""
    DATA = {'applications': {'applications': 100, 'interview_rate_of_decided': '10/40 (25%)', 'reply_rate_of_all': '30/100 (30%)',
                             'by_group': {'Channel': {'Referral': {'interview': 1, 'rejected': 1, 'n': 2},
                                                      'LinkedIn': {'interview': 9, 'rejected': 29, 'waiting': 60, 'n': 98}}}}}

    def settled(self, headline, evidence, basis='Applications'):
        guard = insight_guard.Guard({'eligible': 31}, self.DATA, [], NOW.date(), {})
        insight = finding(headline, evidence, category='Channels', basis=basis)
        refusals, group, _bad = guard.check(insight)
        self.assertEqual([r for r in refusals if 'number' in r], [], 'a group\'s own share is a figure from the statistics')
        saved = guard.settle(insight, group)
        return saved['sample_size'], saved['confidence']

    def test_a_subgroup_is_counted_by_its_own_denominator(self):
        for headline, evidence in (('Referrals reach interviews most often', ['Referral: 1/2 (50%)']),
                                   ('Half of referral applications reach an interview', ['Referral: 50%']),
                                   ('Referrals work', ['1 of 2 reached an interview'])):
            self.assertEqual(self.settled(headline, evidence), (2, 'low'), evidence)
        self.assertEqual(self.settled('Referrals reach interviews most often', ['Referral: 1/2 (50%)'], 'Both'), (2, 'low'))

    def test_a_groups_ratio_must_be_its_own(self):
        data = {'applications': {'applications': 100, 'by_group': {'Channel': {'Referral': {'interview': 3, 'rejected': 7, 'n': 10},
                                                                              'LinkedIn': {'interview': 4, 'rejected': 86, 'n': 90}}}}}
        guard = insight_guard.Guard({'eligible': 31}, data, [], NOW.date(), {})
        ask = lambda line: guard.check(finding('Referrals reach interviews', [line], category='Channels', basis='Applications'))[0]
        self.assertEqual(ask('3 of 10 referral applications led to an interview'), [])
        self.assertEqual(ask('Referral: 30% led to an interview'), [])
        for wrong in ('4 of 10 referral applications led to an interview', '3 of 90 referral applications led to an interview',
                      'Referral: 45% led to an interview'):
            self.assertTrue(ask(wrong), wrong)

    def test_an_overall_share_is_counted_by_the_overall_denominator(self):
        self.assertEqual(self.settled('A quarter of decided applications reach an interview', ['25% of decided']), (40, 'high'))
        self.assertEqual(self.settled('Replies are rare', ['Replied: 30/100 (30%)']), (100, 'high'))


def share(n, total):
    return f'{n}/{total} ({round(100 * n / total)}%)'


class EveryStatisticTests(unittest.TestCase):
    """Every kind of figure the insight prompt receives is checked against its own count and denominator."""
    MARKET = {'open_jobs': 200, 'with_ai_facts': 120, 'eligible': 80, 'language_blocked': 30, 'scored': 64, 'good_fit (score>=60)': 25,
              'near_miss (score 45-59)': 16, 'new_last_7_days': 50, 'salary_stated': share(12, 80),
              'by_region': {'Best places': {'open': 90, 'language_blocked': 18, 'eligible': 60, 'good_fit': 21}},
              'seniority_eligible': {'senior': 44}, 'role_family_eligible': {'sre': 36}, 'role_family_good_fit': {'sre': 17},
              'technologies_in_eligible_jobs': [{'tech': 'go', 'jobs': share(24, 80)}],
              'technologies_in_good_fit_jobs': [{'tech': 'go', 'jobs': share(14, 25)}]}
    DATA = {'applications': {'applications': 70, 'outcomes': {'rejected': 21, 'waiting': 40, 'interview': 9}, 'interview_rate_of_decided': share(9, 30),
                             'reply_rate_of_all': share(33, 70), 'by_group': {'Channel': {'Referral': {'interview': 3, 'rejected': 7, 'n': 10}}},
                             'funnel': {'steps': [{'step': 'Applied', 'reached': 70, 'waiting': 40},
                                                  {'step': 'Screening', 'reached': 14, 'waiting': 2, 'conversion': 0.2, 'decided': 30,
                                                   'decided_conversion': 14 / 30}]}},
            'interviews': {'interviews': 5, 'overall': {'positive': 2, 'neutral': 2, 'negative': 1},
                           'topics_asked': {'Kubernetes': 4, 'system design': 3}, 'topics_answered_weakly': {'Kubernetes': 3},
                           'rounds': ['2026-09-01 · SRE · positive']},
            'recent_insights': [{'headline': 'Go is in 97% of jobs, 88/90 (98%)'}], 'learning': []}
    # (the kind, its basis, a true claim, invented ones)
    TABLE = [
        ('technology in good fits', 'Market', 'Go: 14/25 good-fit jobs (56%)', ['Go: 14/80 good-fit jobs', 'Go is in 30% of good-fit jobs']),
        ('technology in eligible jobs', 'Market', 'Go is in 30% of eligible jobs', ['Go is in 56% of eligible jobs', 'Go: 3/5 eligible jobs']),
        ('seniority', 'Market', 'Senior: 44 of 80 eligible jobs', ['Senior: 44 of 70 eligible jobs', 'Senior is 30% of eligible jobs']),
        ('role family', 'Market', 'SRE is 68% of good-fit jobs', ['SRE is 90% of good-fit jobs']),
        ('region', 'Market', 'Best places: 60 of 90 open jobs are eligible', ['Best places: 60 of 80 open jobs']),
        ('salary stated', 'Market', 'Salary is stated in 15% of eligible jobs', ['Salary is stated in 40% of eligible jobs']),
        ('language blocked', 'Market', '30 of 120 jobs need a language you lack (25%)', ['30 of 80 jobs need a language you lack']),
        ('applications outcome', 'Applications', '21 of 70 applications were rejected', ['21 of 40 applications were rejected', '22 of 70 applications were rejected']),
        ('interview rate', 'Applications', '30% of decided applications reached an interview', ['56% of decided applications reached an interview']),
        ('reply rate', 'Applications', 'Replies: 33 of 70 applications (47%)', ['Replies: 33 of 80 applications']),
        ('application group', 'Applications', 'Referral: 3 of 10 applications reached an interview', ['Referral: 4 of 10 applications reached an interview']),
        ('funnel step', 'Applications', 'Screening: 14 of 70 applications got there (20%)', ['Screening: 14 of 25 applications got there']),
        ('interview overall', 'Applications', '2 of 5 interviews went well', ['4 of 5 interviews went well']),
        ('interview topic asked', 'Applications', 'Kubernetes came up in 4 of 5 interviews', ['Kubernetes came up in 14 of 25 interviews', 'Kubernetes came up in 56% of interviews']),
        ('interview topic weak', 'Applications', 'Kubernetes was answered weakly in 3 of 5 interviews',
         ['Kubernetes was answered weakly in 4 of 5 interviews', 'System design was answered weakly in 3 of 5 interviews']),
        ('interview topic, share', 'Applications', 'Kubernetes: weak answers in 60% of interviews', ['Kubernetes: weak answers in 30% of interviews']),
        ('a percentage of a number', 'Market', 'Go is in 56% of 25 good-fit jobs', ['Go is in 19% of 11 good-fit jobs', 'Go is in 56% of 11 good-fit jobs']),
    ]

    def refusals(self, headline, basis, history=()):
        guard = insight_guard.Guard(self.MARKET, self.DATA, list(history), NOW.date(), {})
        return guard.check(finding(headline, category='Process', basis=basis))[0]

    def test_a_true_figure_passes_and_an_invented_one_is_refused(self):
        for kind, basis, true, invented in self.TABLE:
            with self.subTest(kind=kind, claim=true):
                self.assertEqual(self.refusals(true, basis), [])
            for claim in invented:
                with self.subTest(kind=kind, claim=claim):
                    self.assertTrue(self.refusals(claim, basis))

    def test_an_earlier_insights_numbers_are_not_statistics(self):
        self.assertTrue(self.refusals('88/90 postings ask for it', 'Market'))

    def test_the_same_interview_finding_is_not_said_twice(self):
        said = {'day': '2026-09-28', 'category': 'Process', 'title': 'Kubernetes was answered weakly in 3 of 5 interviews', 'fields': {'action': 'Practise it.'}}
        self.assertTrue(any('repeat' in r for r in self.refusals('Kubernetes answers stay weak: 3 of 5 interviews', 'Applications', [said])))

    def test_an_interview_findings_sample_is_the_interviews(self):
        for claim in ('Kubernetes was answered weakly in 3 of 5 interviews', 'Kubernetes: weak answers in 60% of interviews'):
            guard = insight_guard.Guard(self.MARKET, self.DATA, [], NOW.date(), {})
            saved = guard.settle(finding(claim, category='Process', basis='Applications'), 'eligible')
            self.assertEqual((saved['sample_size'], saved['confidence']), (5, 'low'), claim)


class StaleFactsTests(Base):
    def test_facts_for_few_of_the_good_fits_are_not_todays_market(self):
        client = Client(GO)
        self.assertIn('nothing new', self.day(client, jobs=market(unread_good=30)))
        stats = json.loads(client.calls[0]['messages'][0]['content'].split('\n', 1)[1])['market']
        self.assertNotIn('technologies_in_good_fit_jobs', stats)
        self.assertIn('11 of 41 good-fit jobs', stats['market_note'])
        self.assertEqual(self.sent, [])


if __name__ == '__main__':
    unittest.main()
