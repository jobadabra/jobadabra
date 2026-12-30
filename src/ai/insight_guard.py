"""What code checks before the daily insight is sent: no finding said twice, every figure written from the statistics, confidence capped by the sample, no
out-of-date market.

Why (30 Dec 2026, owner: the insight is "stuck at Go and prometheus saying the same thing over 2 months"): "do not repeat" was only prompt text, the model's
percentages went out unchecked ("19%" of a sample of 11), and the posting facts behind them had stopped in early October. The model names the ids of the
figures behind its finding (src/ai/insight_figures.py) and writes words only; code writes each figure's label and numbers. No AI here; src/ai/insights.py
asks once more when this refuses an answer, then sends nothing. Tests: tests/unit/ai/test_insight_guard.py.

"The same finding" is one that shares a main subject with a sent one: what its figures are about, a technology it names in the headline or action (whatever
the wording or the category, so "Go and Rust" repeats "Go and Prometheus"), or a subject it declared. It may return after REPEAT_DAYS, or sooner when the
numbers it was sent with clearly changed: a share moved by at least CHANGE_POINTS points and CHANGE_JOBS, both times out of MIN_GROUP or more. A finding
marked "Not useful" does not return for NOT_USEFUL_DAYS, whatever the numbers do."""
from datetime import timedelta
import json
import re

from .insight_figures import catalogue
from .insights_data import CATEGORIES, MIN_GROUP, WEEKLY, is_finding

REPEAT_DAYS, NOT_USEFUL_DAYS = 30, 180
CHANGE_POINTS, CHANGE_JOBS = 10, 3
HIGH_GROUP = 30   # a sample this size may be "high"; MIN_GROUP or more "medium"; smaller "low"
TOPICS = ('salary', 'language-requirements', 'reply-rate', 'interview-practice', 'application-volume', 'application-timing',
          'application-channel', 'cover-letter', 'follow-up', 'fit-score', 'other')
CONFIDENCE = ('low', 'medium', 'high')
BASIS = {('jobs',): 'Market', ('applications',): 'Applications', ('interviews',): 'Applications', ('applications', 'interviews'): 'Applications'}

# A figure in the model's words: a percentage, "n of m", or a bare count (not a duration: "a 2-week project").
PERCENT = re.compile(r'\d\s?(?:%|per ?cent\b)')
FRACTION = re.compile(r'(?<![\w.])\d+\s*(?:/|\bout of\b|\bof\b)\s*(?:your |the )?\d+')
NUMBER = re.compile(r'(?<![\w.,-])\d+(?:,\d{3})*(?![\w%]|[.,]\d|[- ]?(?:day|week|month|year|hour|minute)s?\b)')


def has_figure(text, counts=True):
    """True when `text` (the model's own words) holds a percentage or "n of m", or, with `counts`, a bare number that is not a duration."""
    return bool(PERCENT.search(text) or FRACTION.search(text) or (counts and NUMBER.search(text)))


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


class Guard:
    """One day's checks. market: insights.market_stats; data: the other statistics; history: the stored insight records; aliases: technology spellings."""

    def __init__(self, market, data, history, today, aliases):
        self.aliases = aliases
        self.stale = not (market.get('facts_coverage') or {}).get('current', True)
        self.apps = (data.get('applications') or {}).get('applications', 0)
        self.every = every = catalogue(for_model(market), data)
        past = [r for r in history if is_finding(r) and r.get('category') != WEEKLY]
        self.names = {f.subject[5:] for f in every.values() if f.subject.startswith('tech:')} | set(aliases.values())
        self.names |= {s[5:] for r in past for s in _stored(r).get('subjects', []) if s.startswith('tech:')}
        self.topics = {f.subject for f in every.values() if f.subject.startswith('topic:')}
        self.blocked = {}   # subject -> (why, its record)
        self.legacy = {}    # category -> why: an older record that names no subject
        for record in sorted(past, key=lambda r: r.get('day') or ''):
            self._remember(record, today, every)
        self.figures = {key: figure for key, figure in every.items() if figure.subject not in self.blocked}

    def _remember(self, record, today, every):
        stored, fields = _stored(record), record.get('fields') or {}
        day, unwanted = record.get('day') or '', fields.get('feedback') == 'Not useful'
        if day < (today - timedelta(days=NOT_USEFUL_DAYS if unwanted else REPEAT_DAYS)).isoformat():
            return
        said = f"{record.get('title')} {fields.get('action') or ''}"
        subjects = stored.get('subjects') or ['tech:' + t for t in techs_in(said, self.aliases, self.names)] + [
            t for t in self.topics if re.search(rf'(?<!\w){re.escape(t[6:])}(?!\w)', said, re.I)]
        if not subjects and record.get('category') in CATEGORIES:
            self.legacy[record['category']] = f'already sent on {day}'
        for subject in subjects:
            if subject == 'other':
                continue
            if unwanted:
                self.blocked[subject] = (f'marked Not useful on {day}', record)
            elif not self.blocked.get(subject, ('',))[0].startswith('marked'):
                if _changed(stored.get('figures', {}).get(subject), every):
                    self.blocked.pop(subject, None)
                else:
                    self.blocked[subject] = (f'already sent on {day}', record)

    def prompt_figures(self):
        """{id: the line code would write} for the model to choose from: nothing already said."""
        return {key: figure.text for key, figure in self.figures.items()}

    def allowed_subjects(self):
        """What a finding may be about today."""
        return sorted(({f.subject for f in self.figures.values()} | set(TOPICS)) - set(self.blocked) | {'other'})

    def _ids(self, insight):
        """The ids the answer names; a malformed field (not a list of strings) is read as none."""
        ids = insight.get('figures')
        return list(dict.fromkeys(i.strip() for i in ids)) if isinstance(ids, list) and all(isinstance(i, str) for i in ids) else []

    def subjects(self, insight):
        """The finding's main subjects: what its figures are about, the technologies its headline and action name, and what it declared."""
        said = f"{insight.get('headline')} \n {insight.get('action')}"
        found = {self.every[i].subject for i in self._ids(insight) if i in self.every}
        found |= {f'tech:{t}' for t in techs_in(said, self.aliases, self.names)}
        found |= {s for s in insight.get('subjects') or [] if s in TOPICS or s in self.blocked}
        return sorted(found - {'other'})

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

    def check(self, insight):
        """Why the finding may not be sent, one line each; empty: it may."""
        refusals = []
        repeated = self.repeats(insight)
        if repeated:
            refusals.append(f'repeat: {repeated}')
        if self.stale and insight.get('basis') != 'Applications':
            refusals.append('the posting facts are out of date: no finding about what postings ask for')
        ids = self._ids(insight)
        unknown = [i for i in ids if i not in self.every]
        if unknown:
            refusals.append(f"unknown figure ids: {', '.join(unknown)}; use ids from \"figures\"")
        if not ids and insight.get('basis') != 'Applications':
            refusals.append('name in "figures" the ids that show the finding')
        if has_figure(insight.get('headline') or ''):
            refusals.append('write no numbers or percentages in the headline: the app writes the figures of your ids')
        if has_figure(insight.get('action') or '', counts=False):
            refusals.append('write no percentages or "n of m" in the action')
        return refusals

    def settle(self, insight):
        """The finding as it is saved and sent: the figures' lines written here (a line of the model's with a figure in it is left out), the sample and
        basis from those figures, confidence capped by the sample, and what the next days compare against."""
        chosen = {i: self.figures[i] for i in self._ids(insight) if i in self.figures}
        size = min((f.total for f in chosen.values()), default=self.apps)
        cap = 0 if not chosen else 2 if size >= HIGH_GROUP else 1 if size >= MIN_GROUP else 0
        given = insight.get('confidence') if insight.get('confidence') in CONFIDENCE else 'low'
        kinds = tuple(sorted({f.kind for f in chosen.values()}))
        notes = [line for line in insight.get('evidence') or [] if not has_figure(line)]
        subjects, figures = self.subjects(insight), {}
        for key, figure in chosen.items():
            figures.setdefault(figure.subject, {})[key] = [figure.count, figure.total]
        for key, figure in self.every.items():   # a technology only named in the words is compared with all its figures
            if figure.subject in subjects and not any(k in chosen and chosen[k].subject == figure.subject for k in chosen):
                figures.setdefault(figure.subject, {})[key] = [figure.count, figure.total]
        return {**insight, 'evidence': [f.text for f in chosen.values()] + notes, 'sample_size': size,
                'basis': BASIS.get(kinds, 'Both') if kinds else insight.get('basis'),
                'confidence': CONFIDENCE[min(CONFIDENCE.index(given), cap)],
                'data': json.dumps({'subjects': subjects, 'figures': figures})}


def _stored(record):
    try:
        stored = json.loads((record.get('fields') or {}).get('data') or '{}')
    except ValueError:
        return {}
    return stored if isinstance(stored, dict) else {}


def _changed(then, every):
    """The numbers a subject was sent with clearly changed (see the header): the same id, out of MIN_GROUP or more both times."""
    for key, old in (then or {}).items():
        figure = every.get(key)
        if figure and old[1] >= MIN_GROUP and figure.total >= MIN_GROUP:
            if abs(100 * figure.count / figure.total - 100 * old[0] / old[1]) >= CHANGE_POINTS and abs(figure.count - old[0]) >= CHANGE_JOBS:
                return True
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
