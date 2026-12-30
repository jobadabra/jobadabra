"""What code checks before the daily insight is sent: no finding said twice, every figure from the statistics, confidence capped by the sample, no out-of-date market.

Why (30 Dec 2026, owner: the insight is "stuck at Go and prometheus saying the same thing over 2 months"): "do not repeat" was only prompt text, the model's
percentages went out unchecked ("19%" of a sample of 11), and the posting facts behind them had stopped in early October. No AI here; src/ai/insights.py asks
once more when this refuses an answer, then sends nothing. Tests: tests/unit/ai/test_insight_guard.py.

"The same finding" is one that shares a main subject with a sent one: a technology it names in the headline or action (whatever the wording or the category,
so "Go and Rust" repeats "Go and Prometheus"), or a subject it declared. It may return after REPEAT_DAYS, or sooner when its numbers clearly changed: the share
of jobs moved by at least CHANGE_POINTS points and CHANGE_JOBS jobs, both times in a group of MIN_GROUP or more. A finding marked "Not useful" does not return
for NOT_USEFUL_DAYS, whatever the numbers do."""
from datetime import timedelta
import json
import re

from .insight_figures import ELIGIBLE_WORDS, FRACTION, GOOD_WORDS, PERCENT, SHARE, behind, figures, named, of_a_number_ok, source_of
from .insights_data import CATEGORIES, MIN_GROUP, WEEKLY, is_finding

REPEAT_DAYS, NOT_USEFUL_DAYS = 30, 180
CHANGE_POINTS, CHANGE_JOBS = 10, 3
HIGH_GROUP = 30   # a sample this size may be "high"; MIN_GROUP or more "medium"; smaller "low"
TOPICS = ('salary', 'language-requirements', 'reply-rate', 'interview-practice', 'application-volume', 'application-timing',
          'application-channel', 'cover-letter', 'follow-up', 'fit-score', 'other')
CONFIDENCE = ('low', 'medium', 'high')

NUMBER = re.compile(r'(?<![\w.,-])(\d+(?:,\d{3})*)(?![\w%]|[.,]\d|[- ]?(?:day|week|month|year|hour|minute)s?\b)')


def techs_in(text, aliases, names):
    """The technologies `text` names, canonical, in the order they appear. A name of one or two letters ("Go", "R") counts only written with a capital, and not as a verb ("Go to Jobs")."""
    spelled = {name: name for name in names}
    spelled.update({alias: canon for alias, canon in aliases.items() if canon in names})
    found = []
    for spelling, canon in spelled.items():
        for match in re.finditer(rf'(?<![\w+#]){re.escape(spelling)}(?![\w+#])', text or '', re.I):
            if len(spelling) <= 2 and (not match.group(0)[0].isupper() or re.match(r'\s+(?:to|through|over|back|ahead)\b', text[match.end():])):
                continue
            found.append((match.start(), canon))
    return list(dict.fromkeys(canon for _at, canon in sorted(found)))


def _walk(value):
    """Every leaf of the statistics, keys included."""
    if isinstance(value, dict):
        for key, item in value.items():
            yield key
            yield from _walk(item)
    elif isinstance(value, (list, tuple)):
        for item in value:
            yield from _walk(item)
    else:
        yield value


class Guard:
    """One day's checks. market: insights.market_stats; data: the other statistics; history: the stored insight records; aliases: technology spellings."""

    def __init__(self, market, data, history, today, aliases):
        self.market, self.aliases = market, aliases
        self.coverage = market.get('facts_coverage') or {}
        self.stale = not self.coverage.get('current', True)
        self.data = data
        self.tables = {group: {row['tech']: _pair(row['jobs']) for row in market.get(key, [])}
                       for group, key in (('good', 'technologies_in_good_fit_jobs'), ('eligible', 'technologies_in_eligible_jobs'))}
        self.totals = {'good': next((v for k, v in market.items() if k.startswith('good_fit')), 0), 'eligible': market.get('eligible', 0)}
        self.apps = (data.get('applications') or {}).get('applications', 0)
        interviews = data.get('interviews') or {}
        self.interviews = interviews.get('interviews', 0)
        self.interview_topics = {t.lower() for key in ('topics_asked', 'topics_answered_weakly') for t in interviews.get(key, {})}
        self.every = figures(market, data)
        self.group_sizes = {str(value).lower(): row.get('n', 0) for rows in (data.get('applications') or {}).get('by_group', {}).values()
                            for value, row in rows.items() if str(value).lower() not in ('yes', 'no', 'unknown')}
        past = [r for r in history if is_finding(r) and r.get('category') != WEEKLY]
        self.names = {*self.tables['good'], *self.tables['eligible'], *aliases.values()}
        self.names |= {s[5:] for r in past for s in _stored(r).get('subjects', []) if s.startswith('tech:')}
        self.topics = {f'region:{r.lower()}' for r in market.get('by_region', {})}
        self.topics |= {f'seniority:{v}' for v in market.get('seniority_eligible', {})}
        self.topics |= {f'role:{v}' for v in market.get('role_family_eligible', {}) if v}
        self.topics |= set(TOPICS) | {f'topic:{t}' for t in self.interview_topics}
        self.blocked = {}   # subject -> (why, its record)
        self.legacy = {}    # category -> why: an older record that names no subject
        for record in sorted(past, key=lambda r: r.get('day') or ''):
            self._remember(record, today)
        self.numbers = set()
        for leaf in _walk({'market': market, **{k: v for k, v in data.items() if k != 'recent_insights'}}):   # an earlier insight's words are not statistics
            if isinstance(leaf, str):
                self.numbers |= {int(x) for x in re.findall(r'\d+', leaf)}
            elif isinstance(leaf, (int, float)) and not isinstance(leaf, bool):
                self.numbers.add(round(leaf))

    def _applications_behind(self, lines, source):
        """The smallest denominator behind the application or interview figures in `lines`: what a figure they quote is out of, or a group they name."""
        sizes = []
        for line in lines:   # a stated "n of m" is its own denominator, checked already
            sizes += [int(t) for _n, t in FRACTION.findall(line)] or behind(line, source_of(line) or source, self.every, lines[0]) or []
        sizes += [self.group_sizes[g] for line in lines if not PERCENT.search(line) and not FRACTION.search(line) for g in named(line, self.group_sizes)]
        return min(sizes, default=self.interviews if source == 'interviews' else self.apps)

    def _remember(self, record, today):
        stored, fields = _stored(record), record.get('fields') or {}
        day, unwanted = record.get('day') or '', fields.get('feedback') == 'Not useful'
        if day < (today - timedelta(days=NOT_USEFUL_DAYS if unwanted else REPEAT_DAYS)).isoformat():
            return
        said = f"{record.get('title')} {fields.get('action') or ''}"
        subjects = stored.get('subjects') or ['tech:' + t for t in techs_in(said, self.aliases, self.names)] + [f'topic:{t}' for t in named(said, self.interview_topics)]
        if not subjects and record.get('category') in CATEGORIES:
            self.legacy[record['category']] = f'already sent on {day}'
        for subject in subjects:
            if subject == 'other':
                continue
            if unwanted:
                self.blocked[subject] = (f'marked Not useful on {day}', record)
            elif not self.blocked.get(subject, ('',))[0].startswith('marked'):
                if _changed(stored.get('figures', {}).get(subject), self.figures(subject)):
                    self.blocked.pop(subject, None)
                else:
                    self.blocked[subject] = (f'already sent on {day}', record)

    def figures(self, subject):
        """{group: [jobs, out of]} for a subject, from today's statistics; {} for a subject with no share of jobs."""
        if subject.startswith('tech:'):
            return {group: list(table[subject[5:]]) for group, table in self.tables.items() if subject[5:] in table}
        kind, _, name = subject.partition(':')
        counts = self.market.get({'seniority': 'seniority_eligible', 'role': 'role_family_eligible'}.get(kind, ''), {})
        if kind == 'region':
            counts = {r.lower(): c.get('open', 0) for r, c in self.market.get('by_region', {}).items()}
            return {'eligible': [counts[name], self.market.get('with_ai_facts', 0)]} if name in counts else {}
        return {'eligible': [counts[name], self.totals['eligible']]} if name in counts else {}

    def allowed_subjects(self):
        """What a finding may be about today."""
        techs = set() if self.stale else {f'tech:{t}' for table in self.tables.values() for t in table}
        return sorted((techs | (self.topics if not self.stale else set(TOPICS))) - set(self.blocked) | {'other'})

    def subjects(self, insight):
        """The finding's main subjects: the technologies its headline and action name, what it declared, and (naming neither) those of its evidence."""
        declared = [s for s in insight.get('subjects') or [] if s in self.topics or (s.startswith('tech:') and s[5:] in self.names)]
        main = techs_in(f"{insight.get('headline')} \n {insight.get('action')}", self.aliases, self.names)
        said = f"{insight.get('headline')} \n {insight.get('action')}"
        found = {f'tech:{t}' for t in main} | {f'topic:{t}' for t in named(said, self.interview_topics)} | set(declared) - {'other'}
        if not found:
            found = {f'tech:{t}' for line in insight.get('evidence') or [] for t in techs_in(line, self.aliases, self.names)}
        return sorted(found)

    def repeats(self, insight):
        """Why this finding was already said, or ''."""
        subjects = self.subjects(insight)
        for subject in subjects:
            if subject in self.blocked:
                return f'{subject} was {self.blocked[subject][0]}'
        category = insight.get('category')
        if category in self.legacy and not any(s.startswith('tech:') for s in subjects):
            return f'a {category} finding was {self.legacy[category]}'
        return ''

    def _source(self, line, headline_source, basis):
        """'jobs', 'applications', 'interviews' or '': the line's own words, else the headline's; else an application finding's interview topic or group."""
        own = source_of(line) or headline_source
        if own or basis != 'Applications':
            return own
        return 'interviews' if named(line, self.interview_topics) else 'applications' if named(line, self.group_sizes) else ''

    def _line_ok(self, line, headline, group, source):
        """True when every percentage, "n of m" and count in `line` is in the statistics of `source`, about what it names, in the jobs it names (else `group`)."""
        rest = FRACTION.sub(' ', PERCENT.sub(' ', line))
        if not all(int(x.replace(',', '')) in self.numbers for x in NUMBER.findall(rest)) or not of_a_number_ok(line, source, self.every):
            return False
        techs = techs_in(line, self.aliases, self.names)
        labelled = 'good' if GOOD_WORDS.search(line) else 'eligible' if ELIGIBLE_WORDS.search(line) else None
        if not techs and labelled:
            techs = techs_in(headline, self.aliases, self.names)
        if source in ('applications', 'interviews') or not techs or not (PERCENT.search(line) or FRACTION.search(line)):
            return behind(line, source, self.every, headline) is not None
        return self._technologies_ok(line, techs, self.tables[labelled or group])

    def _technologies_ok(self, line, techs, table):
        """True when the line's figures are those of the technologies it names, in the job postings."""
        pairs = [table.get(t) for t in techs]
        for values, fits in (([round(float(p)) for p in PERCENT.findall(line)], lambda v, pair: pair and pair[1] and v == round(100 * pair[0] / pair[1])),
                             ([(int(n), int(t)) for n, t in FRACTION.findall(line)], lambda v, pair: pair and v == tuple(pair))):
            if len(values) == len(pairs):   # "Go and Prometheus in 53% and 19%": in the order named
                if not all(fits(v, pair) for v, pair in zip(values, pairs)):
                    return False
            elif not all(any(fits(v, pair) for pair in pairs) for v in values):
                return False
        return True

    def check(self, insight):
        """-> (refusals, group, bad evidence lines): why the finding may not be sent as it is (empty: it may), and the jobs its figures count."""
        refusals = []
        repeated = self.repeats(insight)
        if repeated:
            refusals.append(f'repeat: {repeated}')
        if self.stale and insight.get('basis') != 'Applications':
            refusals.append('the posting facts are out of date: no finding about what postings ask for')
        headline = insight.get('headline') or ''
        lines = [headline, *(insight.get('evidence') or [])]
        # One group for the whole finding: the one its own words name; naming none or both, the one with the fewest lines that do not match.
        named = {group for group, words in (('good', GOOD_WORDS), ('eligible', ELIGIBLE_WORDS)) if any(words.search(line) for line in lines)}
        candidates = list(named) if len(named) == 1 else ['good', 'eligible'] if self.totals['good'] else ['eligible', 'good']
        basis = insight.get('basis')
        source = self._source(headline, '', basis)
        of = lambda line: self._source(line, source, basis)
        tried = [([line for line in lines if not self._line_ok(line, headline, group, of(line))], group) for group in candidates]
        wrong, group = min(tried, key=lambda pair: len(pair[0]))
        if GOOD_WORDS.search(headline):
            group = 'good'
        if headline in wrong:
            refusals.append(f'a number in the headline is not in the statistics: "{headline}"')
        action = insight.get('action') or ''
        if PERCENT.search(action) and not self._line_ok(action, headline, group, of(action)):
            refusals.append('a number in the action is not in the statistics')
        bad = [line for line in wrong if line != headline]
        if bad:
            refusals.append('these evidence lines have numbers that are not in the statistics: ' + ' | '.join(bad))
        return refusals, group, bad

    def droppable(self, refusals, insight, bad):
        """True when dropping the bad evidence lines alone leaves a finding that may be sent."""
        return bool(bad) and len(refusals) == 1 and refusals[0].startswith('these evidence') and len(bad) < len(insight.get('evidence') or [])

    def settle(self, insight, group):
        """The finding as it is saved and sent: the sample from the statistics, confidence capped by it, and what the next days compare against."""
        subjects = self.subjects(insight)
        market = self.totals[group] or self.totals['eligible']
        lines = [insight.get('headline') or '', *(insight.get('evidence') or [])]
        own = self._applications_behind(lines, self._source(lines[0], '', insight.get('basis')))
        size = {'Applications': own, 'Both': min(market, own) if self.apps else market}.get(insight.get('basis'), market)
        cap = 2 if size >= HIGH_GROUP else 1 if size >= MIN_GROUP else 0
        given = insight.get('confidence') if insight.get('confidence') in CONFIDENCE else 'low'
        return {**insight, 'sample_size': size, 'confidence': CONFIDENCE[min(CONFIDENCE.index(given), cap)],
                'data': json.dumps({'subjects': subjects, 'figures': {s: f for s in subjects if (f := self.figures(s))}})}


def _pair(share):
    found = SHARE.match(share or '')
    return (int(found.group(1)), int(found.group(2))) if found else (0, 0)


def _stored(record):
    try:
        stored = json.loads((record.get('fields') or {}).get('data') or '{}')
    except ValueError:
        return {}
    return stored if isinstance(stored, dict) else {}


def _changed(then, now):
    """The numbers clearly changed (see the header): the same group, MIN_GROUP or more both times."""
    for group in ('good', 'eligible'):
        old, new = (then or {}).get(group), (now or {}).get(group)
        if old and new and old[1] >= MIN_GROUP and new[1] >= MIN_GROUP:
            return abs(100 * new[0] / new[1] - 100 * old[0] / old[1]) >= CHANGE_POINTS and abs(new[0] - old[0]) >= CHANGE_JOBS
    return False


def facts_coverage(jobs, good_fit, today):
    """How much of today's good-fit market has posting facts. jobs: every open job with `ai` and `fit`. Current: half of the good-fit jobs are read, and half of those first seen in the last 30 days."""
    good = [j for j in jobs if j['fit'] and j['fit']['score'] >= good_fit]
    recent = [j for j in good if (j.get('first_seen_at') or '')[:10] >= (today - timedelta(days=30)).isoformat()]
    read = lambda group: sum(bool(j['ai']) for j in group)
    current = 2 * read(good) >= len(good) and (len(recent) < 5 or 2 * read(recent) >= len(recent))
    return {'good_fit_jobs': len(good), 'read': read(good), 'current': current}


def for_model(market):
    """The market as the model sees it: with out-of-date facts, only what does not come from them."""
    coverage = market.get('facts_coverage') or {}
    if coverage.get('current', True):
        return market
    note = (f"Posting facts are out of date: read for only {coverage['read']} of {coverage['good_fit_jobs']} good-fit jobs. "
            "Say nothing about what postings ask for today (technologies, seniority, salary, places, languages).")
    return {**{k: market[k] for k in ('open_jobs', 'new_last_7_days', 'facts_coverage') if k in market}, 'market_note': note}
