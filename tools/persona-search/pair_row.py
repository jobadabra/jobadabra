"""The "Search before/after" row of a search PR's checks list: one verdict per pair, from the same numbers the PR comment shows (tools/persona-search/pair.py).
Why (13 Nov 2026, owner via sa: "Can we add the before/after as a CI check on the PR ?" · "instead of having \"DONT MERGE\"... we'll just have red check"): a pair's result lived only
in a comment and the search-hold label. A check run, not a commit status, because only a check run can be grey (neutral) and red; a status can only be green or hold the PR open.
The row's meaning is pair_rule.py's, the one rule (owner, 3 Jan 2027: "If it's red, we never want to merge. If it's green, then that's because we want to merge"): RED = a loss, no clear improvement, or nothing named;
GREEN = the named thing improved and nobody lost; PENDING = this run could not measure it: once more by itself, then it waits for a new run (never red for a run that failed: that is not the PR's fault).
"All checks passed" reads the row (tools/pr_verdict_pair_gate.py), so a red row cannot be merged.
Tests: tests/tooling/ci/test_pair_row.py."""
import json
import re
import sys
from pathlib import Path

from engine_calls import HUNG_SHORT_MS  # beside this file; the one line (45 s) of a hung short call
import pair_rule  # beside this file: what makes the row green or red
from pair_rule import BAND_FLOOR, band  # noqa: F401 (pair.py and the tests read them here)

EXPECT_MIN = 11   # a pair's usual length (setup, draft, searches, judge): run 43498213279 took 10 min
# TODO(AI): the band from the last 3 main searches of a profile, when the Trello re-measure stores them (2026-11-13)


def ends(started_hm, minutes=EXPECT_MIN):
    """'hh:mmZ' `minutes` after 'hh:mm' (a UTC clock time), for "running since 20:29Z, ends ~20:40Z"."""
    hour, minute = (int(part) for part in started_hm.split(':')[:2])
    total = hour * 60 + minute + minutes
    return f'{total // 60 % 24:02d}:{total % 60:02d}Z'


def running(started_hm, what='running'):
    """The title of a row that has not ended."""
    return f'{what} since {started_hm}Z, ends ~{ends(started_hm)}'


SUBSCRIPTIONS = {'codex', 'claude'}   # the pair's chain (free-chain.mjs): either may answer a call when the other fails


def one_kind(engines):
    """True when the engines that answered a side may be counted together: one engine, or the two subscriptions (owner, 2 Dec 2026, asked via
    AskUserQuestion: "if both codex and claude have credits, it should work the same with any of them"); Free AI beside another engine is not."""
    return len(engines) <= 1 or set(engines) <= SUBSCRIPTIONS


def why_not_counted(rows):
    """Why people's sides did not count, from their side rows ({person: {'main': [...], 'pr': [...]}}): boards not shared, refused AI calls, two AIs, a broker wait over the limit, or a side that failed."""
    reasons = []
    flat = [r for sides in rows.values() for r in sides['main'] + sides['pr']]
    if any(r.get('shared') is False for r in flat):
        reasons.append("boards not shared (the draft's proposal or its web search failed)")
    counted_in = [r for r in flat if not r.get('valid') and r.get('shared') is not False]
    if any(r.get('failed') for r in counted_in):
        reasons.append('a side had AI calls refused by the broker')
    if any(not one_kind(r.get('engines') or []) for r in counted_in):
        reasons.append('a side was answered by Free AI beside another AI')
    if any((r.get('short_call_max_ms') or 0) > HUNG_SHORT_MS for r in counted_in):
        reasons.append(f'a side had a short AI call over {HUNG_SHORT_MS // 1000} s')
    # Why (13 Nov 2026): a side not valid for refused calls or mixed AIs is not "slow"; the wait is the reason only when neither is.
    if any(r.get('wait_p90_ms') is not None and not r.get('failed') and one_kind(r.get('engines') or []) and (r.get('short_call_max_ms') or 0) <= HUNG_SHORT_MS for r in counted_in):
        reasons.append('a side waited over 20 s at the broker')
    return '; '.join(reasons) or 'a side failed before its search'


RUN_AGAIN = 'gh workflow run search-pair.yml -f pr=<n> -f people=<them>'
KEPT = re.compile(r'<!-- pair-kept (\{.*?\}) -->')   # the first run's numbers, in the row's own text, for the second run that repeats only some people


def kept_of(summary):
    """{people, things} the first run left in its row's text, or {}."""
    hit = KEPT.search(summary or '')
    return json.loads(hit.group(1)) if hit else {}


def decide(done, ran, seen, spreads, attempt, rows, newer_head=False, kept=None, claims=(), named=(), nothing=False, second_ran=True):
    """{conclusion, title, summary, rerun} of a pair, by pair_rule.judge. done: pair.measured() ({person: {before, after, d, line}}); ran: the people dispatched; seen: those with any side;
    spreads: {person: spread or None}; rows: pair.sides(); kept: the first run's numbers (kept_of) when this is the run again; claims: the people the PR's Moves lines name; named: its Improves lines (pair_rule.named);
    nothing: it says `Moves: nothing`; second_ran: False when the second run was asked but never started.
    conclusion: success (green), failure (red), neutral (a newer head), pending (not measured: the row stays open)."""
    if newer_head:
        return {'conclusion': 'neutral', 'title': 'superseded: the PR has a newer head, its pair runs on that', 'summary': '', 'rerun': []}
    kept = kept or {}
    people = {**kept.get('people', {}), **done}
    spreads = {**{person: m.get('d') for person, m in kept.get('people', {}).items()}, **spreads}
    measured = {str(person) for person in (*ran, *people)}
    claims = [person for person in sorted(map(str, claims)) if person in measured] or sorted(map(str, claims))   # a person an earlier pair measured is not asked of this one
    asked = list(named) or [{'what': 'right jobs', 'board': None, 'person': person} for person in claims]
    things = pair_rule.improvements(asked, people, rows, spreads, kept.get('things', ()))
    gone_first = [person for person, m in kept.get('people', {}).items() if person in done and pair_rule.emptied(m)]   # measured again in this run: none twice is a loss
    verdict = pair_rule.judge(people, spreads, things, nothing, gone_first)
    lost = any(m['before'] - m['after'] > band(spreads.get(person)) or (person in gone_first and pair_rule.emptied(m)) for person, m in people.items())
    doubt = [person for person, m in people.items() if pair_rule.emptied(m)]
    memory = '<!-- pair-kept ' + json.dumps({'people': {person: {k: m.get(k) for k in ('before', 'after', 'd')} for person, m in people.items()}, 'things': things}) + ' -->'
    missing = [person for person in ran if person not in people]
    if (missing or verdict['colour'] == 'open') and not lost and (asked or nothing):
        # Why (3 Jan 2027, owner through the Coordinator session; replaces 14 Nov's red "not valid twice"): a run that could not measure says nothing about the PR, so it is never its red; it is not green either.
        # Why (Gitar on #4065, and on #3967: "the turn found no room, the workflow must not queue a second long wait"): only a person who HAD a side is run again.
        if missing:
            why = f"{', '.join(pair_rule.who(str(p)) for p in missing)}: {why_not_counted({p: rows[p] for p in missing if p in rows})}"
            again = [person for person in [*missing, *doubt] if person in seen]
        else:
            why = verdict['title'].split(': ', 1)[1].rstrip('.')
            again = sorted({t['person'] for t in things if t['before'] is None and t['person'] in seen} | {p for p in doubt if p in seen})
        retry = attempt < 2 and bool(again)
        twice = attempt >= 2 and second_ran and bool(again)
        title = f"Not decided yet{' after two runs' if twice else ''}: {why}"
        then = ('It runs once more by itself. If that run does not start, start it by hand: ' if retry else 'This is not the PR\'s fault. Start it again later: ') + f'`{RUN_AGAIN}`'
        text = pair_rule.page({**verdict, 'why': f'Neither green nor red, because this run could not measure everything. {then}'})
        end = '; it runs once more' if retry else '; run it again'
        return {'conclusion': 'pending', 'title': pair_rule.clip(title, 140 - len(end)) + end, 'summary': f'{text}\n\n{memory}', 'rerun': again if retry else []}
    return {'conclusion': {'green': 'success', 'red': 'failure'}[verdict['colour']], 'title': pair_rule.clip(verdict['title']), 'summary': f'{pair_rule.page(verdict)}\n\n{memory}', 'rerun': []}


def safe(text):
    """A check run's text without the characters its API refuses in a title (control characters)."""
    return re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', ' ', text)


# The row's states and who may move it (Design, 13 Nov 2026, after four Gitar rounds on 1/3; sa: "going in circles = the design is wrong"). ONE function, next_row(old_row, event), is the only place a row changes;
# the workflows only read the row, call it, and write what it returns. A finished row is never rewritten (a new pair gets a new row beside it); a run writes the row only while its run id is the row's owner.
#
#   state       is                                   moved by (event)                     to
#   (no row)    -                                    opened | carried (start workflow)    waiting | nothing | unnamed | carried
#                                                    started (a pair by hand)             running
#   waiting     queued; the other checks not green   started (claim: the dispatched pair) running      owner = that run
#                                                    opened (other people)                waiting / nothing / unnamed
#   running     a pair's attempt 1 in flight         ended: numbers, a loss               counted (failure)
#                                                    ended: numbers, no loss              counted (success)
#                                                    ended: not counted, a side ran       rerunning     owner = nobody until the second run claims it
#                                                    ended: not counted, any other        unproven
#                                                    ended / died: a newer head exists    superseded
#                                                    died: any other                      unproven
#   running | rerunning                              searching (the room is ours)         same state, title only (owner's run)
#   rerunning   attempt 2 asked or in flight         started (claim, or a pair by hand)   rerunning     owner = that run (only while nobody owns it)
#                                                    ended / died                         as running, attempt 2 (never asks a third)
#   unproven    ended without numbers; "run it again"  started (a pair by hand)            running
#   counted | carried | superseded | nothing | unnamed   FINISHED: no event rewrites it
# "ended"/"died" from a run that is not the row's owner change nothing (a duplicate or late run).
STATES = ('waiting', 'running', 'rerunning', 'unproven', 'counted', 'carried', 'superseded', 'nothing', 'unnamed')
FINISHED = ('counted', 'carried', 'superseded', 'nothing', 'unnamed')
IN_FLIGHT = ('running', 'rerunning')


def external_id(state, people, owner=''):
    """What the row keeps in its external_id: `search-pair:<state>:<people, sorted>:<owner run id>`; the whole state lives there, so any later event can read it without a database."""
    return f"search-pair:{state}:{','.join(sorted(str(p) for p in people))}:{owner}"


def parse_external_id(value):
    """(state, people as strings, owner run id) of a row's external_id, or (None, [], '') when it is not ours."""
    hit = re.fullmatch(r'search-pair:([a-z]+):([^:]*):?([^:]*)', value or '')
    if not hit or hit.group(1) not in STATES:
        return None, [], ''
    return hit.group(1), [p for p in hit.group(2).split(',') if p], hit.group(3)


def _out(state, people, status, title, summary, *, conclusion=None, owner='', rerun=(), new=False, now=None):
    """A row's next value: the body of the check-run call (`api`), the people to dispatch again (`rerun`) and whether it is a new row (`new`)."""
    api = {'status': status, 'external_id': external_id(state, people, owner), 'output': {'title': safe(title)[:140], 'summary': safe(summary)}}
    if conclusion:
        api['conclusion'] = conclusion
    if now and status == 'in_progress':
        api['started_at'] = now
    return {'noop': False, 'state': state, 'api': api, 'rerun': list(rerun), 'new': new}


def _noop(state, why):
    return {'noop': True, 'why': why, 'state': state, 'api': {}, 'rerun': [], 'new': False}


def _place(old_state, old_people, state, people, status, conclusion, title, summary):
    """A row from the start workflow (opened, carried): never over a pair in flight, never again for the same state and people, a new row beside a finished one."""
    if old_state in IN_FLIGHT:
        return _noop(old_state, 'a pair is in flight: its row stands')
    if old_state == state and old_people == [str(p) for p in sorted(people, key=str)]:
        return _noop(old_state, 'the row already says this')
    return _out(state, people, status, title, summary, conclusion=conclusion, new=old_state is None or old_state in FINISHED)


def _next_row(old, event):
    """The row after `event`, given its `old` value ({external_id, summary} of the head's row, or {} for none): {noop, state, api, rerun, new}. Events (kind):
    opened {verdict: waiting|nothing|unnamed, people, title, summary} · carried {people, conclusion, title, summary} · started {run_id, run_url, started, now, people, claim} · searching {run_id, started}
    · ended {run_id, run_url, comment_url, done, ran, seen, spreads, rows, newer, rerun_failed, claims} · died {run_id, run_url, ended, newer}. The table above says which moves exist; any other is a noop."""
    old = old or {}
    state, people_was, owner = parse_external_id(old.get('external_id'))
    kind, run = event['kind'], str(event.get('run_id') or '')
    summary_was = old.get('summary') or ''
    if kind == 'opened':
        verdict = event['verdict']
        shape = {'waiting': ('queued', None), 'nothing': ('completed', 'success'), 'unnamed': ('completed', 'failure')}[verdict]
        return _place(state, people_was, verdict, event.get('people', []), shape[0], shape[1], event['title'], event['summary'])
    if kind == 'carried':
        return _place(state, people_was, 'carried', event['people'], 'completed', event['conclusion'], event['title'], event['summary'])
    if kind == 'started':
        by_hand_ok = state is None or state in ('waiting', 'unproven', *FINISHED) or (state == 'rerunning' and not owner)
        # Why (13 Nov 2026, mac-95 against the table): a claim takes a rerunning row only while nobody owns it, like a pair by hand; a second dispatched run must not steal it.
        claim_ok = state == 'waiting' or (state == 'rerunning' and not owner)
        if not (claim_ok if event['claim'] else by_hand_ok):
            return _noop(state, 'another pair holds this row, or it is not waiting for one')
        again = state == 'rerunning'
        title = running(event['started'], 'running once more' if again else 'waiting for room at the broker')
        text = summary_was if again else f"Before/after pair for {', '.join(str(p) for p in event['people'])}: main and the PR searched at the same minute, one run a side. The numbers land here and in the PR comment."
        return _out('rerunning' if again else 'running', event['people'], 'in_progress', title, text, owner=run, new=state is None or state in FINISHED, now=event.get('now'))
    if state not in IN_FLIGHT or owner != run:
        return _noop(state, 'not this run\'s row (a finished row, or another run owns it)')
    if kind == 'searching':   # the turn is ours: the title says the searches began ("ends ~" counts from the pair's own start)
        return _out(state, people_was, 'in_progress', running(event['started'], 'searching main and the PR'), summary_was, owner=run)
    where = f"\n\nOne run a side. Run: {event['run_url']}"
    if kind == 'died':
        # Why (13 Nov 2026, mac-95 against the table "ended / died: a newer head exists -> superseded"): a run that died for any reason on an old head is superseded, never "run it again".
        if event['newer']:
            return _out('superseded', people_was, 'completed', f"superseded: this run ended ({event['ended']}) and a newer head took over", 'A newer head took over.' + where, conclusion='neutral')
        title = f"not counted: the pair ended ({event['ended']}) with no numbers; run it again (gh workflow run search-pair.yml)"
        return _out('unproven', people_was, 'in_progress', title, (summary_was + '\n\n' if summary_was else '') + title + where)
    kept = kept_of(summary_was) if state == 'rerunning' else {}
    attempt = 2 if state == 'rerunning' or event.get('rerun_failed') else 1
    d = decide(event['done'], event['ran'], event['seen'], event['spreads'], attempt, event['rows'], newer_head=event['newer'], kept=kept,
               claims=event.get('claims') or (), named=event.get('named') or (), nothing=bool(event.get('nothing')), second_ran=not (event.get('rerun_failed') and state != 'rerunning'))
    text = d['summary'] or 'No numbers.'
    title = d['title'] + (' (the second run did not start)' if event.get('rerun_failed') and d['conclusion'] == 'pending' else '')
    if d['conclusion'] == 'pending':
        return _out('rerunning' if d['rerun'] else 'unproven', people_was, 'in_progress', title, text, rerun=d['rerun'])
    final = {'neutral': 'superseded', 'failure': 'counted', 'success': 'counted'}[d['conclusion']]
    return _out(final, people_was, 'completed', title, text, conclusion=d['conclusion'])


LINK = '[Open the search run]('


def next_row(old, event):
    """_next_row's row, with a link to the run as the summary's FIRST line whenever the event names the run.
    Why (14 Nov 2026, owner on #4187: "I don't see the actual run"; sa measured it): GitHub ignores `details_url` for a check run the github-actions app creates, so "Details" opens the row's own page, which had no link to the run;
    the summary is the one text that page shows. A link already first is replaced, never doubled."""
    out = _next_row(old, event)
    if out['noop'] or not event.get('run_url') or 'output' not in out['api']:
        return out
    rest = out['api']['output']['summary']
    if rest.startswith(LINK):
        rest = rest.split('\n\n', 1)[1] if '\n\n' in rest else ''
    out['api']['output']['summary'] = f"{LINK}{event['run_url']})" + (f'\n\n{rest}' if rest else '')
    return out


def main(argv):
    """`pair_row.py next <old.json> '<event json>'` prints next_row's result as json (the workflows' only way to move a row, with pair.py row for an `ended` event)."""
    if len(argv) == 4 and argv[1] == 'next':
        old = json.loads(Path(argv[2]).read_text(encoding='utf-8') or '{}')
        print(json.dumps(next_row(old, json.loads(argv[3]))))
        return 0
    print(main.__doc__, file=sys.stderr)
    return 2


if __name__ == '__main__':
    sys.exit(main(sys.argv))
