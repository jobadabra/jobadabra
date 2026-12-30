"""Every figure the daily insight may quote, each with its own count and denominator, and which of them a line of a finding talks about.

Why (30 Dec 2026, reviews on #5446): with one pool of percentages a claim passed on any statistic's number, and a claim naming a technology was
held to the job postings' counts even when it spoke of interviews. A line's source is what its own words say (jobs, applications or interviews); a line
that says none takes the headline's. Where none can be told, a named technology is held to the job postings (strict: a true claim may be dropped,
an invented one is not sent). Used by src/ai/insight_guard.py. Tests: tests/unit/ai/test_insight_guard.py EveryStatisticTests."""
import re
from typing import NamedTuple

GOOD_WORDS = re.compile(r'\b(?:good|best|strong|top)[- ](?:fit|match)', re.I)
ELIGIBLE_WORDS = re.compile(r'\beligible\b|\ball (?:open )?(?:jobs|postings)\b', re.I)
SHARE = re.compile(r'(\d+)/(\d+) \((\d+)%\)')
PERCENT = re.compile(r'(\d+(?:\.\d+)?)\s?(?:%|per ?cent\b)')
FRACTION = re.compile(r'(?<![\w.])(\d+)\s*(?:/|\bout of\b|\bof\b)\s*(?:your |the )?(\d+)(?![\w%]|\.\d)')
PERCENT_OF = re.compile(r'(\d+(?:\.\d+)?)\s?%\s+of\s+(?:your |the |all )?(\d+)(?![\w%]|\.\d)')

JOB_WORDS = re.compile(r'\b(?:jobs?|postings?|listings?|eligible|good[- ]fit|best[- ]fit)\b', re.I)
APPLICATION_WORDS = re.compile(r'\b(?:appl(?:y|ied|ies|ication|ications)|repl(?:y|ies|ied)|rejections?|rejected|decided|outcomes?|'
                               r'(?:reach\w*|led to|got|get) (?:an? )?(?:your )?interviews?)\b', re.I)
INTERVIEW_WORDS = re.compile(r'\b(?:interviews?|interviewers?|weak(?:ly)?)\b', re.I)
WEAK_WORDS = re.compile(r'\bweak(?:ly)?\b', re.I)
ASKED_WORDS = re.compile(r'\b(?:asked|came up|comes up|topics?)\b', re.I)


class Figure(NamedTuple):
    source: str   # 'jobs', 'applications' or 'interviews'
    label: str    # what the count is of, lower case; '' for a total no line has to name
    part: str     # 'good' / 'eligible' jobs, 'asked' / 'weak' interview topics, else ''
    count: int
    total: int


def _from_share(source, label, share, part=''):
    return [Figure(source, label, part, int(n), int(t)) for n, t, _p in SHARE.findall(str(share))]


def _jobs(market):
    good = next((v for k, v in market.items() if k.startswith('good_fit')), 0)
    eligible, facts, opened = market.get('eligible', 0), market.get('with_ai_facts', 0), market.get('open_jobs', 0)
    found = _from_share('jobs', 'salary', market.get('salary_stated'))
    for key, part in (('technologies_in_good_fit_jobs', 'good'), ('technologies_in_eligible_jobs', 'eligible')):
        found += [f for row in market.get(key, []) for f in _from_share('jobs', row['tech'].lower(), row['jobs'], part)]
    for key, part, total in (('seniority_eligible', 'eligible', eligible), ('role_family_eligible', 'eligible', eligible),
                             ('role_family_good_fit', 'good', good)):
        found += [Figure('jobs', str(name or '').lower(), part, n, total) for name, n in market.get(key, {}).items()]
    for place, counts in market.get('by_region', {}).items():
        in_place = counts.get('open', 0)
        found += [Figure('jobs', place.lower(), '', counts.get(k, 0), in_place) for k in ('language_blocked', 'eligible', 'good_fit')]
        found += [Figure('jobs', place.lower(), '', in_place, facts)]
    near = next((v for k, v in market.items() if k.startswith('near_miss')), 0)
    for label, count, total in (('language', market.get('language_blocked', 0), facts), ('', eligible, facts), ('', good, eligible),
                                ('', good, market.get('scored', 0)), ('', near, market.get('scored', 0)), ('', market.get('new_last_7_days', 0), opened)):
        found.append(Figure('jobs', label, '', count, total))
    return found


def _applications(stats):
    total = stats.get('applications', 0)
    found = _from_share('applications', '', stats.get('interview_rate_of_decided')) + _from_share('applications', '', stats.get('reply_rate_of_all'))
    found += [Figure('applications', '', '', n, total) for n in stats.get('outcomes', {}).values()]
    for rows in stats.get('by_group', {}).values():
        for value, row in rows.items():
            size, decided = row.get('n', 0), row.get('n', 0) - row.get('waiting', 0)
            counts = [row.get('interview', 0), row.get('rejected', 0), sum(row.get(k, 0) for k in ('interview', 'rejected', 'replied'))]
            label = '' if str(value).lower() in ('yes', 'no', 'unknown') else str(value).lower()
            found += [Figure('applications', label, '', n, of) for n in counts for of in (size, decided)]
    before = 0
    for step in (stats.get('funnel') or {}).get('steps', []):
        reached, waiting = step.get('reached', 0), step.get('waiting', 0)
        found += [Figure('applications', '', '', reached, before), Figure('applications', '', '', waiting, reached),
                  Figure('applications', '', '', reached, step.get('decided') or 0)]
        before = reached
    return found


def _interviews(stats):
    total = stats.get('interviews', 0)
    asked, weak = stats.get('topics_asked', {}), stats.get('topics_answered_weakly', {})
    found = [Figure('interviews', '', '', n, total) for n in stats.get('overall', {}).values()]
    found += [Figure('interviews', topic.lower(), 'asked', n, total) for topic, n in asked.items()]
    for topic, n in weak.items():
        found += [Figure('interviews', topic.lower(), 'weak', n, of) for of in (total, asked.get(topic, 0))]
    return found


def figures(market, data):
    """Every Figure of the insight's statistics (market: insights.market_stats; data: applications and interviews of insights_data.py), those out of nothing left out."""
    every = _jobs(market) + _applications(data.get('applications') or {}) + _interviews(data.get('interviews') or {})
    return [f for f in every if f.total]


def named(line, labels):
    """The labels `line` names, as whole words (a plural too)."""
    return {label for label in labels if label and re.search(rf'(?<!\w){re.escape(label)}s?(?!\w)', line, re.I)}


def source_of(line):
    """Where the line's own words say its figures come from, or ''."""
    applications = APPLICATION_WORDS.search(line)
    if JOB_WORDS.search(line) and not applications:
        return 'jobs'
    if applications:
        return 'applications'
    return 'interviews' if INTERVIEW_WORDS.search(line) else ''


def _part_fits(figure, line):
    if figure.source == 'interviews':
        wanted = 'weak' if WEAK_WORDS.search(line) else 'asked' if ASKED_WORDS.search(line) else ''
    else:
        wanted = 'good' if GOOD_WORDS.search(line) else 'eligible' if ELIGIBLE_WORDS.search(line) else ''
    return not wanted or not figure.part or figure.part == wanted


def behind(line, source, every, headline=''):
    """The denominators behind each percentage and "n of m" of `line`, from the figures of `source` ('' : any) about what it names (naming nothing:
    what `headline` names; neither: the totals no line has to name); None when one of them matches none."""
    pool = [f for f in every if not source or f.source == source]
    names = {f.label for f in pool}
    labels = named(line, names) or named(headline, names) or {''}
    pool = [f for f in pool if f.label in labels and _part_fits(f, line)]
    claims = [lambda f, v=round(float(p)): v == round(100 * f.count / f.total) for p in PERCENT.findall(line)]
    claims += [lambda f, v=(int(n), int(t)): v == (f.count, f.total) for n, t in FRACTION.findall(line)]
    totals = [[f.total for f in pool if fits(f)] for fits in claims]
    return None if not all(totals) else [min(found) for found in totals]


def of_a_number_ok(line, source, every):
    """"19% of 11": the percentage must be a share of that very number."""
    return all(any(f.total == int(t) and round(float(p)) == round(100 * f.count / f.total) for f in every if not source or f.source == source)
               for p, t in PERCENT_OF.findall(line))
