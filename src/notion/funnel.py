#!/usr/bin/env python3
"""Application funnel: how many applications reached each step, the conversion between steps,
and which step to improve. No AI, so it costs nothing.

Read from the active store (src/stores). With Notion, written to the "📈 Conversion" section of the 🎯 Pipeline page
by the scheduled run (after the ledger sync); other stores have no such page (the app's Focus draws the funnel from
the same numbers, src/focus_state.py). Passed to the daily insight as `funnel`. Guarded by tests/unit/notion/test_funnel.py.

Usage:
  python -m src.notion.funnel            # print the funnel
  python -m src.notion.funnel --write    # also update the Pipeline page (Notion only)
"""
from ..ui_copy import text, join
import argparse
import os
import sys

from .ledger import OUTCOME_STAGES, REPLY
from .origin import INBOUND, origin as origin_of, row_origin as _row_origin

PIPELINE_PAGE_ID = os.getenv('NOTION_PIPELINE_PAGE', '')
HEADING = '📈 Conversion'
PREPARED_STAGES = ('Kit ready', 'Applying')
CLOSED_STAGES = {'Rejected', 'Withdrawn', 'No response'}
# Too few decided applications at a step to call its conversion good or bad.
MIN_DECIDED = 5

# (step, which stages or event kinds count as having reached it, rule-of-thumb conversion from the
# previous step, what to work on when the step converts below that).
STEPS = [
    ('📝 Prepared', None, None, ''),
    ('📨 Applied', set(OUTCOME_STAGES), 0.6,
     'Drafted kits are piling up unsent. Submit the ready kits, or raise the auto-kit fit threshold '
     'so fewer, better jobs get a kit.'),
    # A person answered: a reply, or a screening or later. A rejection alone isn't one (most are automatic emails);
    # one after a reply or a screening still counts through those.
    ('💬 Human reply', {REPLY, 'Screening', 'Interview scheduled', 'Interviewing', 'Offer'}, 0.25,
     'Few humans answer. Targeting and the CV are the levers: apply within 3 days of posting, favour '
     'roles scored 70+, tailor the CV summary to the job, try recruiter platforms and referrals.'),
    ('📞 Screening', {'Screening', 'Interview scheduled', 'Interviewing', 'Offer'}, 0.4,
     'People answer but do not move you to a screening. The CV passes a human but the fit does not: check '
     'seniority, location and language requirements before applying.'),
    # Interview scheduled is also used for a booked screening call, so only Interviewing proves this step.
    ('🧑‍💻 Interviews', {'Interviewing', 'Offer'}, 0.5,
     'Screenings do not turn into interviews. Review the 🎤 Interviews notes: salary and notice-period '
     'answers, the 2-minute pitch, and questions about the team.'),
    ('🏆 Offer', {'Offer'}, 0.25,
     'Interviews do not turn into offers. Use the interview reviews: practise the weakest topics and '
     'ask for feedback after each round.'),
]


def row_origin(row, kinds=()):
    """'inbound' or 'outbound' for an Applications row (src/notion/origin.py): its Origin column, else derived."""
    return _row_origin(row, kinds)


# The inbound funnel (Focus): the outbound funnel's own step sets, so "screening" means the same on both.
INBOUND_STEPS = [('📥 Contacted you', None), ('📞 Screening', STEPS[3][1]), ('🧑‍💻 Interviews', STEPS[4][1]),
                 ('🏆 Offers', STEPS[5][1])]


def inbound_counts(apps):
    """Opportunities that found you: how many contacted you, and how many of them reached a screening, interviews
    and an offer (ever reached, like the outbound funnel)."""
    reached = [sum(1 for a in apps if marks is None or a['seen'] & marks) for _, marks in INBOUND_STEPS]
    return dict(zip(('contacted', 'screening', 'interviews', 'offers'), reached))


def inbound_funnel(apps):
    """One dict per inbound step: how many ever reached it, their share of those who contacted you, and their links
    (apps: {'seen', 'url'}) for the Jobs list a click shows."""
    contacted = len(apps)
    steps = []
    for index, (name, marks) in enumerate(INBOUND_STEPS):
        here = [a for a in apps if marks is None or a['seen'] & marks]
        steps.append({'step': text('focusCards.funnel.inbound' + str(index), name), 'reached': len(here), 'of_contacted': len(here) / contacted if contacted else None,
                      'urls': [a['url'] for a in here if a.get('url')]})
    return steps


def _key(record_id):
    return (record_id or '').replace('-', '')


def reached(stores):
    """Per outbound application (src/notion/origin.py): the set of stages and event kinds it has reached, and its
    current stage. Opportunities that found you (inbound) are not in the funnel. stores: the active store (src/stores)."""
    rows = stores.applications.list(stages=list(OUTCOME_STAGES + PREPARED_STAGES))
    kinds = {}  # oldest first: the first contact decides inbound or outbound
    for event in sorted(stores.events.list(), key=lambda event: event.get('at') or ''):
        kinds.setdefault(_key(event.get('app_id')), []).append(event.get('kind') or '')
    apps = []
    for row in rows:
        stage, ordered = row.get('stage') or '', kinds.get(_key(row['id']), [])
        inbound = origin_of(source=row.get('source') or '', stage=stage, notes=row.get('notes') or '', kinds=ordered,
                            origin=row.get('origin') or '') == INBOUND
        if counts(stage, inbound, row.get('applied_on')):
            apps.append({'stage': stage, 'seen': set(ordered) | {stage}})
    return apps


def counts(stage, inbound, applied_on):
    """True when an application is in this funnel: an outbound one prepared or sent, or an opportunity that found you once you
    applied to it (an Applied on date, at an outcome stage).
    Why (8 Dec 2026, owner: "Fix the data (Recommended)"): the funnel's Applied is the Jobs screen's Applied card's rule
    (desktop/renderer/jobs-view.js isSent): an inbound job you applied to counts on both; it stays in the Inbound funnel too."""
    if inbound:
        return bool(applied_on) and stage in OUTCOME_STAGES
    return stage in OUTCOME_STAGES + PREPARED_STAGES


def funnel(apps):
    """One dict per step: reached, conversion from the previous step, waiting (still open there)."""
    steps, previous = [], None
    for index, (name, marks, benchmark, advice) in enumerate(STEPS):
        # Sent and later steps: only an application whose stage is sent now (an Applied event under a stage put back to Applying,
        # "nothing was submitted", is not one), as the Jobs Applied card counts (desktop/renderer/jobs-view.js isSent).
        here = apps if marks is None else [a for a in apps if a['seen'] & marks and a['stage'] in OUTCOME_STAGES]
        nxt = STEPS[index + 1][1] if index + 1 < len(STEPS) else None
        # Still open at this step: reached it, not the next one, not closed.
        waiting = [a for a in here if a['stage'] not in CLOSED_STAGES and not (nxt and a['seen'] & nxt)]
        step = {'step': text('focusCards.funnel.step' + str(index), name), 'reached': len(here), 'waiting': len(waiting), 'benchmark': benchmark, 'advice': text('focusCards.funnel.advice' + str(index), advice) if advice else ''}
        if previous is not None:
            step['from'] = previous['reached']
            step['decided'] = previous['reached'] - previous['waiting']
            step['conversion'] = len(here) / previous['reached'] if previous['reached'] else None
            step['decided_conversion'] = len(here) / step['decided'] if step['decided'] else None
        steps.append(step)
        previous = step
    applied = steps[1]['reached']
    for step in steps[1:]:
        step['of_applied'] = step['reached'] / applied if applied else None
    return steps


def focus(steps):
    """The step to improve: the earliest one below its rule of thumb with enough decided applications."""
    for step in steps[1:]:
        rate = step.get('decided_conversion')
        if rate is not None and step['decided'] >= MIN_DECIDED and rate < step['benchmark']:
            return step
    return None


def pct(value):
    return '—' if value is None else f'{round(value * 100)}%'


def summary(steps):
    """Plain-language lines for the page and the insight prompt."""
    lines = []
    step = focus(steps)
    if step:
        lines.append(text('focusCards.funnel.m001', 'Improve {step}: {value} of decided applications get here, rule of thumb {value2}. {advice}', {'step': step['step'], 'value': pct(step['decided_conversion']), 'value2': pct(step['benchmark']), 'advice': step['advice']}))
    else:
        lines.append(text('focusCards.funnel.m002', 'No step is clearly below its rule of thumb yet.'))
    prepared, applied = steps[0], steps[1]
    if prepared['waiting'] >= max(2 * applied['reached'], MIN_DECIDED):
        lines.append(text('focusCards.funnel.m003', 'Biggest lever now is volume: {waiting} applications are prepared but not sent, against {reached} sent. More applications also make the later steps measurable.', {'waiting': prepared['waiting'], 'reached': applied['reached']}))
    small = [s['step'] for s in steps[1:] if s['decided'] < MIN_DECIDED and s['from']]
    if small:
        lines.append(text('focusCards.funnel.m004', 'Too early to judge {value}: fewer than {MIN_DECIDED} decided applications reached the step before it.', {'value': join(', ', small), 'MIN_DECIDED': MIN_DECIDED}))
    open_ = [text('focusCards.funnel.m005', '{waiting} at {step}', {'waiting': s['waiting'], 'step': s['step']}) for s in steps[1:-1] if s['waiting']]
    if open_:
        lines.append(join("", [join("", [text('focusCards.funnel.m006', 'Still open: '), join(', ', open_)]), '.']))
    return lines


def _cell(text, bold=False):
    return [{'type': 'text', 'text': {'content': text}, 'annotations': {'bold': bold}}]


def blocks(steps, now_text):
    header = ['Step', 'Reached', 'From previous', 'Of applied', 'Still open here']
    rows = [header] + [[
        s['step'], str(s['reached']),
        '—' if 'from' not in s else f"{pct(s['conversion'])}  ({s['reached']}/{s['from']})",
        pct(s.get('of_applied')) if 'of_applied' in s else '—', str(s['waiting'])] for s in steps]
    table = {'object': 'block', 'type': 'table', 'table': {
        'table_width': len(header), 'has_column_header': True, 'has_row_header': True,
        'children': [{'object': 'block', 'type': 'table_row',
                      'table_row': {'cells': [_cell(c, bold=i == 0) for c in row]}}
                     for i, row in enumerate(rows)]}}
    lines = summary(steps)
    callout = {'object': 'block', 'type': 'callout', 'callout': {
        'icon': {'type': 'emoji', 'emoji': '💡'}, 'color': 'yellow_background',
        'rich_text': _cell('Where to improve\n', bold=True) + _cell('\n'.join(lines))}}
    note = {'object': 'block', 'type': 'paragraph', 'paragraph': {'rich_text': [{
        'type': 'text', 'text': {'content': f'From previous = share of the previous step that got this far. '
                                             f'Rule of thumb is judged on decided applications only (not still '
                                             f'open). Updated {now_text} by the scheduled run.'},
        'annotations': {'italic': True, 'color': 'gray'}}]}}
    return [table, callout, note]


def write(stores, steps, now_text):
    """The 📈 Conversion section of the 🎯 Pipeline page: a Notion-only output, written by the notion adapter
    (src/stores/notion.py pipeline_page). False on a store without that page (the app's Focus shows the funnel)."""
    page = getattr(stores, 'pipeline_page', None)
    return bool(page and page(HEADING, blocks(steps, now_text)))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--write', action='store_true', help='update the Pipeline page')
    args = parser.parse_args(argv)
    from datetime import datetime
    from ..stores import open_stores
    stores = open_stores()
    steps = funnel(reached(stores))
    for s in steps:
        print(f"{s['step']:<16} {s['reached']:>3}  {pct(s.get('conversion')):>5}  open {s['waiting']}")
    print('\n'.join(summary(steps)))
    if args.write:
        if write(stores, steps, datetime.now().strftime('%d %b %H:%M')):
            print('Pipeline page updated.')
        else:
            print('No Pipeline page with this store: the app shows the funnel on Focus.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
