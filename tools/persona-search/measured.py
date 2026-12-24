"""Whether a Find jobs night can measure, or did measure, anything: a night that measured nothing is never a pass.

Why (owner, 24 Dec 2026: "Yes, use them"): run 51496538939 ended green with all 18 rows "the press wrote no numbers", while both weekly AI limits were used up.
`limits`: the broker's /health on stdin; exit 1 when neither Codex nor Claude has anything left this week (an unread or unreadable answer lets the night start).
`verdict FILE`: exit 1 when not one person asked for gave numbers. PERSONAS = the JSON list of the run's people.
"""
import json
import os
import sys
import time

from recording_room import claude_week

NOTHING_LEFT = 'Nothing measured: no AI left for this week. No search was run.'


def none_left(health, now=None):
    """True only when the broker says both weeks are at their lines."""
    lines, codex = health.get('lines') or {}, (health.get('limits') or {}).get('usedPercent')
    known, claude = claude_week(health, time.time() if now is None else now)
    codex_line = (lines.get('week') or {}).get('scheduled', 100)
    return isinstance(codex, (int, float)) and codex >= codex_line and known and claude is not None and claude >= lines.get('claude', 90)


def gave_numbers(row):
    """Whether this verdict row (gate.py compare) is a press that ran and was timed; a press that wrote no numbers, or one marked not run, is not."""
    return isinstance(row.get('seconds'), (int, float)) and row.get('kind') != 'not-run'


def nothing_measured(verdict, people):
    """The line to show when none of `people` gave numbers, else ''."""
    if any(row.get('persona') in people and gave_numbers(row) for row in verdict.get('rows') or []):
        return ''
    return f'Nothing measured: 0 of {len(people)} people gave numbers. This night is not a pass.'


def say(line):
    """Prints `line` as a GitHub error annotation and adds it to the run's summary when GITHUB_STEP_SUMMARY is set."""
    print(f'::error::{line}')
    summary = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with open(summary, 'a', encoding='utf-8') as out:
            out.write(f'{line}\n')


def main(argv):
    if argv[1] == 'limits':
        try:
            line = NOTHING_LEFT if none_left(json.load(sys.stdin)) else ''
        except (ValueError, AttributeError, TypeError):
            line = ''
    else:
        with open(argv[2], encoding='utf-8') as file:
            line = nothing_measured(json.load(file), json.loads(os.environ['PERSONAS']))
    if line:
        say(line)
    return 1 if line else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
