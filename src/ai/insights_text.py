"""What the Insights messages say: the honesty rules shared by both prompts, the weekly report's schema and prompt, and the weekly Telegram text and Notion page body.
Guarded by tests/unit/ai/test_insights.py."""
from datetime import date
import re
from html import escape

from .. import notification_cards as cards, notification_language
from ..notion import funnel
from . import learning, try_line
from .writing_rules import RULES as WRITING_RULES
from ..suggestions import DOOR_LABEL_MAX, DOORS


HONEST = """
Say only what the statistics show:
- The headline is a finding with a number from the statistics. Never state a situation the statistics do not \
contain (for example that the search is paused or the market is empty): zero or very few rows means "not enough \
data yet", not a fact about the market or the owner.
- With a small sample or no applications, say so in the headline ("Not enough data yet: 3 jobs, 0 applications") \
and make the next step collecting data (run a search, send applications), not a strategy change.
- The next step is one sentence under 100 characters that starts with a verb and names where to act in the app \
(Strategy, Profile, Jobs, Applying). No "clarify with a recruiter", no advice that does not follow from the headline.
"""


WEEKLY_SCHEMA = {
    'type': 'object', 'additionalProperties': False,
    'description': 'Every text is written TO the owner: "you" and "your", never "the owner", "the candidate" or their name. Only facts from the material given; a figure not in it is left out.',
    'required': ['headline', 'finding', 'summary', 'worked', 'change', 'focus', 'confidence'],
    'properties': {
        'headline': {'type': 'string', 'description': 'The week in one sentence, max 110 characters, with a number from the statistics; "Not enough data yet" when the sample is tiny'},
        'finding': {'type': 'string', 'description': 'The single most useful finding about the search right now, one sentence under 160 characters with a '
                    'number from the statistics: what the daily insight would say. Not a repeat of the headline or the focus'},
        'summary': {'type': 'string', 'description': '2-3 sentences: what happened this week, with numbers'},
        'worked': {'type': 'array', 'items': {'type': 'string'}, 'description': '0-3 things that worked, with evidence'},
        'change': {'type': 'array', 'items': {'type': 'string'},
                   'description': '1-3 concrete changes for next week (strategy, CV, skills, targets), with the reason'},
        'focus': {'type': 'string', 'description': 'The single most important focus for next week: one sentence under 100 characters, starting with a verb'},
        'confidence': {'type': 'string', 'enum': ['high', 'medium', 'low']},
    },
}
WEEKLY_SCHEMA['required'].append('issues')
WEEKLY_SCHEMA['properties']['issues'] = learning.ISSUE_SCHEMA
# Why (28 Oct 2026, owner; #insights PR 1a): Your week's button does the focus in one press; a button that only opens a screen "is noise".
WEEKLY_SCHEMA['required'].append('next_action')
WEEKLY_SCHEMA['properties']['next_action'] = {
    'type': 'object', 'additionalProperties': False, 'required': ['door', 'label'],
    'description': 'A button shown beside the focus, never instead of it (the focus still names where to act in the app): the one thing the '
                   'app can do for you in one press that best serves the focus, or "none"',
    'properties': {
        'door': {'type': 'string', 'enum': [*DOORS, 'none'],
                 'description': 'find_jobs: search for new jobs now. tune: review the changes to your search that your results support. '
                                'tailor: tailor CVs and cover letters for your top matches (several jobs at once, never one you name). '
                                'prep: prepare for an interview coming up. '
                                'none: none of these serves the focus; never pick one that only loosely fits'},
        'label': {'type': 'string', 'description': f'The button, at most {DOOR_LABEL_MAX} characters, starting with a verb ("Find jobs now"); '
                                                   'it says what the button does, never one job or employer; empty when door is none'}}}

WEEKLY_SYSTEM = """You write the owner's search analysis inside Jobadabra (on Mondays, or whenever they ask: "Analyze my job search"). Look back at the \
days data.applications.period names (applications sent, replies, the market, the daily insights and how the owner rated them) \
and forward to next week. The report is read days later, so name those days as dates ("15 Dec – 21 Dec") wherever you say when, \
in the headline too, and never write "last 7 days" or "this week". Same rules as the daily insight: only numbers from the statistics; no claims \
about why applications fail below {min_group} applications in a group; direct and specific, no filler, \
no emojis. "worked" may be empty in a quiet week; never pad it.

The owner's profile (their CV and preferences) follows.

"""
WEEKLY_SYSTEM = WRITING_RULES + '\n\n' + learning.RULES + '\n' + HONEST + '\n' + WEEKLY_SYSTEM


def days_words(period):
    """'15 Dec – 21 Dec' in the message's language, from {'from', 'to'} ISO days."""
    first, last = (date.fromisoformat(period[end]) for end in ('from', 'to'))
    day = lambda value: cards.join(' ', [str(value.day), cards.words(f'focus.month.{value.month}')])
    return cards.words('weekly.period', {'first': day(first), 'last': day(last)})


def weekly_message(report, page_url='', tried=None, *, period=None):
    """The weekly message. `period`: the days its figures count, named under its title (none = no subtitle); `tried`: what try_line.chosen gave, for its last block."""
    # No summary paragraph: it restated the numbers in 80 words (owner, 19 Dec 2026, via coordinator 27: every message "scans in 2-3 seconds"); it stays in the full report.
    blocks = [cards.block(escape(report['headline']), cards.fact(cards.words('weekly.finding'), report.get('finding')))]
    if report['worked']:
        blocks.append(cards.block(cards.words('weekly.worked'), *[f'• {escape(item)}' for item in report['worked']]))
    blocks.append(cards.block(cards.words('weekly.change'), *[f'• {escape(item)}' for item in report['change']]))
    blocks.append(cards.block(cards.words('weekly.focus'), escape(report['focus'])))
    if tried:
        blocks.append(try_line.block(tried))
    footer = cards.join('', [f'<a href="{escape(page_url, quote=True)}">', cards.words('weekly.fullReport'), '</a>']) if page_url else ''
    return cards.card(cards.words('weekly.title'), days_words(period) if period else '', blocks, emoji='📊', footer=footer)


def counted(counts):
    """{'Rejected': 3, 'Replied': 2} as '3 rejected, 2 replied'; 'none' when empty."""
    return ', '.join(f'{count} {name.lower()}' for name, count in counts.items()) or 'none'


def weekly_blocks(report, stats):
    """Page body: the written report, then the numbers behind it."""
    coverage = stats['market'].get('facts_coverage') or {}
    stale = not coverage.get('current', True)
    para = lambda kind, content: {'object': 'block', 'type': kind,
                                  kind: {'rich_text': [{'text': {'content': content[:1900]}}]}}
    blocks = ([para('callout', report['finding'])] if report.get('finding') else []) + [para('paragraph', report['summary'])]
    issues = report.get('issues') or []
    blocks += [para('heading_3', 'Priorities from recurring evidence')]
    if issues:
        for issue in issues:
            blocks += [para('paragraph', f"{issue['issue']} — {issue['applications']} applications, {issue['employers']} employers"),
                       para('bulleted_list_item', issue['action'])]
            blocks += [para('bulleted_list_item', f"{r['company']} · {r['source_type']}: {ref['quote']} · {r['url']}")
                       for r, ref in zip(issue['sources'], issue['support'])]
    else:
        blocks += [para('paragraph', 'Not enough independent evidence for global advice yet. '
                        'A recurring issue needs 3 applications, 2 employers and 2 source types, '
                        'with employer feedback or interview reviews from at least 2 applications. '
                        'Individual observations below remain tentative.')]
    if report['worked']:
        blocks += [para('heading_3', 'What worked')] + [para('bulleted_list_item', w) for w in report['worked']]
    blocks += [para('heading_3', 'Change next week')] + [para('bulleted_list_item', c) for c in report['change']]
    blocks += [para('heading_3', 'Focus'), para('paragraph', report['focus'])]
    apps, market, week = stats['applications'], stats['market'], stats['week']
    days = ' – '.join(f'{value.day} {value:%b}' for value in (date.fromisoformat(apps['period'][end]) for end in ('from', 'to')))
    blocks += [para('heading_3', 'Numbers'),
               para('bulleted_list_item', f"Applications: {apps['applications']} total, {apps['applied_last_7_days']} from {days}; "
                                          f"outcomes {counted(apps['outcomes'])}; interview rate of decided {apps['interview_rate_of_decided']}"),
               para('bulleted_list_item', f"Replies, {days}: {counted(week['event_counts'])}"),
               para('bulleted_list_item', _market_line(market, days, stale)),
               para('bulleted_list_item', f"Technologies are not shown: posting facts cover {coverage['read']} of {coverage['good_fit_jobs']} good-fit jobs."
                    if stale else 'Top technologies in best-fit jobs: ' + ', '.join(
                        f"{t['tech']} {t['jobs']}{'' if t['in_profile'] else ' (not in profile)'}"
                        for t in market['technologies_in_good_fit_jobs'][:8]))]
    daily = [para('bulleted_list_item', f"{i['date']} · {i['category']}: {i['headline']} — {i['feedback'] or 'no feedback'}")
             for i in week['insights_last_7_days']]
    blocks += [para('heading_3', f'Daily insights, {days}')] + (daily or [para('paragraph', 'None.')])
    return blocks[:95]


def _market_line(market, days, stale):
    """The week's market figures; with out-of-date posting facts, only the ones that do not come from them."""
    if stale:
        return f"Market: {market['open_jobs']} open jobs, {market['new_last_7_days']} new, {days}"
    return (f"Market: {market['open_jobs']} open jobs, {market['eligible']} eligible, {market['language_blocked']} need a language you don't have, "
            f"{market['new_last_7_days']} new, {days}")


def plural(count, singular):
    """'1 application', '4 applications' — a sample size of one is common, and "1 applications" read as a bug."""
    return f"{count} {singular if count == 1 else singular + 's'}"


OPEN_ACTIVITY = 'https://www.jobadabra.top/open?view=activity'   # Recent activity, where the whole report is (desktop/lib/app-links.js)
ACTION_MAX = 80


def action_of(change):
    """The action of one "change" line, as the AI wrote it: the words before its reason ("Clear the backlog of 38 prepared applications in Applying: only 1 went
    out…" → "Clear the backlog of 38 prepared applications in Applying"), cut at a word when still long. Its reason stays in the whole report."""
    first = re.split(r'\s*:\s', str(change or '').strip(), maxsplit=1)[0].strip()
    return first if len(first) <= ACTION_MAX else first[:ACTION_MAX].rsplit(' ', 1)[0].rstrip(',;') + '…'


def week_part(report, data, day, locale='en'):
    """The weekly report as one part of the daily e-mail (jobadabra-web shared/daily-mail.js cleanPart): up to 4 figures from the numbers the report was written from,
    and the actions of its "change" lines (owner, 15 Dec 2026: "Right now it's too much text. It's like a novel."; picture approved). No AI call; the report is not cut.
    The reply rate is low (red) only where the funnel itself says so: enough decided applications and below its rule of thumb (src/notion/funnel.py focus)."""
    say = lambda key, **values: notification_language.render(f'weekly.{key}', values, locale=locale)
    applications, market = data.get('applications') or {}, data.get('market') or {}
    coverage = market.get('facts_coverage') or {}
    good = next((value for key, value in market.items() if key.startswith('good_fit')), None)
    if not coverage.get('current', True):
        good = coverage['good_fit_jobs']   # every scored good fit, not only the ones whose facts were read
    figures = [{'n': str(applications.get('applied_last_7_days') or 0), 'label': say('figSent', days=days_words(applications['period']))}]
    if good is not None:
        figures.append({'n': str(good), 'label': say('figGood')})
    if market.get('new_last_7_days') is not None:
        figures.append({'n': str(market['new_last_7_days']), 'label': say('figNew')})
    steps = (applications.get('funnel') or {}).get('steps') or []
    reply = steps[2] if len(steps) > 2 else {}   # 💬 Human reply (funnel.STEPS)
    if reply.get('decided_conversion') is not None and reply.get('benchmark'):
        low = reply['decided'] >= funnel.MIN_DECIDED and reply['decided_conversion'] < reply['benchmark']
        figures.append({'n': f"{round(100 * reply['decided_conversion'])}%", 'label': say('figReplied', usual=f"{round(100 * reply['benchmark'])}%"), **({'low': True} if low else {})})
    return {'id': 'week', 'row': 'app-weekly', 'title': say('week'), 'listTitle': say('toChange'), 'figures': figures,
            'lines': [action_of(change) for change in (report.get('change') or [])[:3] if action_of(change)],
            'more': {'text': say('fullReportShort'), 'url': OPEN_ACTIVITY}, 'keys': [f'week:{day}'], 'once': True}


def insight_part(insight, row_id, locale='en'):
    """The day's insight as one part of the daily e-mail (jobadabra-web shared/daily-mail.js, kind 'note'): the finding, then the next step (owner, 16 Dec 2026:
    "these parts are too wordy"). Its evidence, sample size, confidence and basis stay in the app and in the Telegram card."""
    say = lambda key: notification_language.render(key, {}, locale=locale)
    return {'id': 'insight', 'row': '', 'n': 0, 'short': '', 'title': f"💡 {say('insight.title')}", 'once': True, 'keys': [f'i:{row_id}'[:40]],
            'lines': [insight['headline'], f"{say('notice.nextStep')}: {insight['action']}"]}
