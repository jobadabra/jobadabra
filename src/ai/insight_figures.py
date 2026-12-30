"""Every statistic the daily insight may quote, as a figure with a short stable id and the sentence code writes for it.

Why ids (30 Dec 2026, five review findings on #5446 of one kind): code guessed from free words which statistic a sentence meant, and each kind and wording
opened a gap ("7 of 10 reached an interview" passed when 7 were rejections). Now the model names ids from this list, and code writes the label, the
outcome and the numbers itself (src/ai/insight_guard.py); the model's own words carry no figures. The statistics are insights.market_stats and
insights_data.py's, unchanged. Tests: tests/unit/ai/test_insight_guard.py."""
import re
from typing import NamedTuple

OUTCOMES = {'interview': 'reached an interview', 'rejected': 'were rejected', 'answered': 'got an answer'}


class Figure(NamedTuple):
    subject: str   # what the finding is about, for "said before": 'tech:go', 'channel:referral', 'app.reply-rate'
    kind: str      # 'jobs', 'applications' or 'interviews'
    text: str      # the evidence line, written by code
    count: int
    total: int     # the sample: what the count is out of (the count itself for a plain number)


def _slug(name):
    return re.sub(r'[^a-z0-9+#]+', '-', str(name).lower()).strip('-')


def _pair(share):
    found = re.match(r'(\d+)/(\d+)', str(share or ''))
    return (int(found.group(1)), int(found.group(2))) if found else (0, 0)


class _List(dict):
    def share(self, key, subject, kind, what, count, total):
        """"<what>: 3 of 10 (30%)"; nothing when there is no `total` to be out of."""
        if total:
            self[key] = Figure(subject or key, kind, f'{what}: {count} of {total} ({round(100 * count / total)}%)', count, total)

    def number(self, key, kind, what, count):
        if count:
            self[key] = Figure(key, kind, f'{what}: {count}', count, count)


def _jobs(found, market):
    good = next((v for k, v in market.items() if k.startswith('good_fit')), 0)
    near = next((v for k, v in market.items() if k.startswith('near_miss')), 0)
    eligible, facts, scored = market.get('eligible', 0), market.get('with_ai_facts', 0), market.get('scored', 0)
    for key, prefix, jobs in (('technologies_in_good_fit_jobs', 'good', 'good-fit'), ('technologies_in_eligible_jobs', 'all', 'eligible')):
        for row in market.get(key, []):
            found.share(f"{prefix}.tech.{_slug(row['tech'])}", f"tech:{row['tech']}", 'jobs', f"{row['tech'].title()} in {jobs} jobs", *_pair(row['jobs']))
    for key, prefix, kind, jobs, total in (('seniority_eligible', 'all', 'seniority', 'eligible', eligible),
                                           ('role_family_eligible', 'all', 'role', 'eligible', eligible),
                                           ('role_family_good_fit', 'good', 'role', 'good-fit', good)):
        for name, count in market.get(key, {}).items():
            if name:
                found.share(f'{prefix}.{kind}.{_slug(name)}', f'{kind}:{name}', 'jobs', f'{kind.title()} {name} among {jobs} jobs', count, total)
    for place, counts in market.get('by_region', {}).items():
        for part, what in (('eligible', 'eligible'), ('good_fit', 'a good fit'), ('language_blocked', 'blocked by language')):
            found.share(f'region.{_slug(place)}.{_slug(part)}', f'region:{place.lower()}', 'jobs', f'{place}, jobs {what}', counts.get(part, 0), counts.get('open', 0))
        found.share(f'region.{_slug(place)}.open', f'region:{place.lower()}', 'jobs', f'Jobs in {place}', counts.get('open', 0), facts)
    found.share('jobs.salary', 'salary', 'jobs', 'Eligible jobs that state a salary', *_pair(market.get('salary_stated')))
    found.share('jobs.language', 'language-requirements', 'jobs', 'Jobs needing a language you lack', market.get('language_blocked', 0), facts)
    found.share('jobs.eligible', '', 'jobs', 'Read jobs you are eligible for', eligible, facts)
    found.share('jobs.good_fit', 'fit-score', 'jobs', 'Scored jobs that are a good fit', good, scored)
    found.share('jobs.near_miss', 'fit-score', 'jobs', 'Scored jobs that nearly fit', near, scored)
    found.share('jobs.new_week', '', 'jobs', 'Open jobs new in the last 7 days', market.get('new_last_7_days', 0), market.get('open_jobs', 0))
    found.number('jobs.open', 'jobs', 'Open jobs', market.get('open_jobs', 0))


def _applications(found, stats):
    total = stats.get('applications', 0)
    found.number('app.total', 'applications', 'Applications sent', total)
    for key, field, what in (('app.week', 'applied_last_7_days', 'sent in the last 7 days'), ('app.month', 'applied_last_30_days', 'sent in the last 30 days')):
        found.share(key, 'application-volume', 'applications', f'Applications {what}', stats.get(field) or 0, total)
    found.share('app.interview_rate', '', 'applications', 'Decided applications that reached an interview', *_pair(stats.get('interview_rate_of_decided')))
    found.share('app.reply_rate', 'reply-rate', 'applications', 'Applications that got an answer', *_pair(stats.get('reply_rate_of_all')))
    for outcome, count in stats.get('outcomes', {}).items():
        found.share(f'app.outcome.{_slug(outcome)}', '', 'applications', f"Applications with the outcome {outcome.replace('_', ' ')}", count, total)
    for group, rows in stats.get('by_group', {}).items():
        for value, row in rows.items():
            if str(value).lower() != 'unknown':
                _group(found, group, value, row)
    before = 0
    for step in (stats.get('funnel') or {}).get('steps', []):
        name, reached, key = step.get('step'), step.get('reached', 0), f"funnel.{_slug(step.get('step'))}"
        found.share(f'{key}.reached', key, 'applications', f'Funnel, reached {name}, of the step before', reached, before)
        found.share(f'{key}.decided', key, 'applications', f'Funnel, reached {name}, of those decided', reached, step.get('decided') or 0)
        found.share(f'{key}.waiting', key, 'applications', f'Funnel, still waiting at {name}', step.get('waiting', 0), reached)
        before = reached


def _group(found, group, value, row):
    """One application group's outcomes, out of all of it and out of its decided ones."""
    size, decided = row.get('n', 0), row.get('n', 0) - row.get('waiting', 0)
    counts = {'interview': row.get('interview', 0), 'rejected': row.get('rejected', 0),
              'answered': sum(row.get(k, 0) for k in ('interview', 'rejected', 'replied'))}
    for outcome, count in counts.items():
        key, subject = f'app.{_slug(group)}.{_slug(value)}.{outcome}', f'{group}:{value}'.lower()
        found.share(key, subject, 'applications', f'{group} {value}, applications that {OUTCOMES[outcome]}', count, size)
        found.share(f'{key}.decided', subject, 'applications', f'{group} {value}, decided applications that {OUTCOMES[outcome]}', count, decided)


def _interviews(found, stats):
    total, asked = stats.get('interviews', 0), stats.get('topics_asked', {})
    found.number('iv.total', 'interviews', 'Interviews reviewed', total)
    for outcome, count in stats.get('overall', {}).items():
        found.share(f'iv.overall.{outcome}', 'interview-practice', 'interviews', f'Interviews that went {outcome}', count, total)
    for topic, count in asked.items():
        found.share(f'iv.asked.{_slug(topic)}', f'topic:{topic.lower()}', 'interviews', f'{topic} came up in interviews', count, total)
    for topic, count in stats.get('topics_answered_weakly', {}).items():
        subject = f'topic:{topic.lower()}'
        found.share(f'iv.weak.{_slug(topic)}', subject, 'interviews', f'{topic} answered weakly, of all interviews', count, total)
        found.share(f'iv.weak_of_asked.{_slug(topic)}', subject, 'interviews', f'{topic} answered weakly, of the interviews that asked it', count, asked.get(topic, 0))


def catalogue(market, data):
    """{id: Figure} of today's statistics (market: insights.market_stats, or what the model is given of it; data: applications and interviews of
    insights_data.py); a statistic out of nothing is left out."""
    found = _List()
    _jobs(found, market)
    _applications(found, data.get('applications') or {})
    _interviews(found, data.get('interviews') or {})
    return dict(found)
