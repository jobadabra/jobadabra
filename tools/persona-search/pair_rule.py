"""The one rule of a search PR's before/after check: what makes it green, red or not decided, and its short table in plain words (read by pair_row.py and pair.py).
Why (3 Jan 2027, owner, through the Coordinator session): "this check always is failing/red but you still recommend me to merge... Let's make it legit. If it's red, we never want to merge. If it's green,
then that's because we want to merge". The old rule asked right jobs to rise by 8 or more in one run, also for people with 1 to 3 right jobs, so a true repair of one board could not be green.
  RED     somebody lost more right jobs than their usual difference, or the thing the PR names did not improve in this same run, or the PR names nothing.
  GREEN   nobody lost more than that, and every named thing improved, measured in both sides' own logs.
  NEITHER the run could not measure it (AI refused, slow, or the two sides never opened the same page of the board): it runs once more by itself, then waits; never the PR's red.
The PR names it in its body, the pair writes the numbers: `Improves: jobs read from jobindex.dk 0 → pending (p18)`. What can be named: see MEASURES. An old `Moves: p3 right jobs 2 → pending (...)`
names right jobs; beside an Improves line it only names a person to watch.
How much is an improvement (measured on the 16 pairs of 7 Dec 2026 - 2 Jan 2027 whose logs were kept): two searches of one minute open different pages of a board by luck alone (86 of 261 boards gave "more",
89 "fewer"), so only the pages BOTH sides asked for are counted. Then "twice as many, and 10 more" came by luck in 2 of 139 boards, and "10 more" alone in 5.
Tests: tests/tooling/ci/test_pair_rule.py."""
import json
import re
import urllib.parse
from pathlib import Path

HERE = Path(__file__).resolve().parent
BAND_FLOOR = 7   # right jobs a person may lose before a pair is red, whatever their own spread is (the same-minute noise floor, see band)
PERSON = r'(?:p\d{1,2}|[a-z]\d{2})'
IMPROVES = re.compile(r'^(?P<lead>[ \t]*[-*]?[ \t]*)\**Improves:\**[ \t]*(?P<what>(?:jobs|pages) read from (?P<board>[\w.-]+\.[a-z]{2,})|right jobs|seconds to the first relevant job)'
                      r'(?:[ \t]+(?P<before>[\d.?]+))?[ \t]*(?:→|->)[ \t]*(?P<after>pending|[\d.]+)[ \t]*\((?P<person>' + PERSON + r')\)[ \t]*(?=\r?$)', re.M)   # a body edited on GitHub's website ends its lines with \r\n
# what -> (is it an improvement, the words for how much is needed)
MEASURES = {
    'jobs': (lambda before, after: after >= 2 * before and after - before >= 10, 'twice as many, and at least 10 more'),
    'pages': (lambda before, after: after >= 2 * before and after - before >= 2, 'twice as many, and at least 2 more'),
    'seconds': (lambda before, after: after <= before / 2 and before - after >= 20, 'half the time, and at least 20 seconds sooner'),
}


def band(spread):
    """The right jobs one person may lose before the row is red: their own spread when it is above BAND_FLOOR, else BAND_FLOOR.
    Why (13 Nov 2026, Gitar on #4114; sa's run 43498213279 gave 8 vs 15 for the same code, tr's c04 15 / 17 / 36 in three same-minute rounds): the night's spread is across days (1-2 jobs for a steady person), not main-vs-PR noise of one minute."""
    return max(spread, BAND_FLOOR) if spread is not None else BAND_FLOOR


def who(person):
    """'Civil Engineer, Denmark' for p18: a fictional person's job and country, the id itself when the lists are not here."""
    try:
        if person.startswith('p'):
            row = json.loads((HERE / 'gate-personas.json').read_text(encoding='utf-8'))['personas'][int(person[1:]) - 1]
        else:
            row = next(r for r in json.loads((HERE / 'search-profiles.json').read_text(encoding='utf-8'))['profiles'] if r['id'] == person)
        return f"{re.sub(r' *[(].*?[)]', '', row['title'])}, {row['country']}"
    except (OSError, ValueError, KeyError, IndexError, StopIteration, TypeError):
        return person


def named(body):
    """[{what, board, person, pending}] of the body's Improves lines, each once, in order."""
    out = []
    for hit in IMPROVES.finditer(body or ''):
        one = {'what': ' '.join(hit['what'].split()), 'board': hit['board'], 'person': hit['person'], 'pending': hit['after'] == 'pending'}
        if not any((o['what'], o['person']) == (one['what'], one['person']) for o in out):
            out.append(one)
    return out


def filled(body, measured):
    """The body with each measured Improves line's numbers written by the pair, never by the author. measured: improvements() rows."""
    def line(hit):
        got = next((m for m in measured if m['what'] == ' '.join(hit['what'].split()) and m['person'] == hit['person'] and m['before'] is not None), None)
        return f"{hit['lead']}Improves: {got['what']} {got['before']:g} → {got['after']:g} ({got['person']})" if got else hit.group(0)
    return IMPROVES.sub(line, body or '')


ROUND = re.compile(r"^\[\d+s\] Job boards: .*? round '.*?: (?:(?P<none>page not read)|(?P<jobs>\d+) job\(s\) on the page)(?P<rest>.*?)(?P<url>https?://\S+)", re.M)


def boards(run_log):
    """{host: {address: jobs on that page, or None when it did not answer}} from a search's round lines (src/sources/board_round_log.py)."""
    out = {}
    for hit in ROUND.finditer(run_log):
        host = re.sub(r'^(www|m)\.', '', urllib.parse.urlsplit(hit['url']).hostname or '')
        through = re.search(r'read through its \w+: (\d+) job\(s\)', hit['rest'])   # no card on the page, its jobs came from the page's own data or feed
        jobs = None if hit['none'] else max(int(hit['jobs']), int(through.group(1)) if through else 0)
        pages = out.setdefault(host, {})
        was = pages.get(hit['url'])
        pages[hit['url']] = jobs if was is None else max(was, jobs or 0)
    return out


def _measure(claim, sides):
    """(before, after) of one named thing for its person, or (None, None) when this run cannot tell. sides: {'main': [side rows], 'pr': [side rows]}; one that is not valid gives no number (pair.measured's rule)."""
    mine, theirs = sides['main'], sides['pr']
    if not all(r.get('valid') for r in mine + theirs):
        return None, None
    if claim['what'].startswith('seconds'):
        get = lambda rows: [float(r['first_s']) for r in rows if re.fullmatch(r'\d+(\.\d+)?', str(r.get('first_s')))]   # noqa: E731
        a, b = get(mine), get(theirs)
        return (sum(a) / len(a), sum(b) / len(b)) if a and b and len(a) == len(b) == len(mine) else (None, None)
    before = after = pages = 0
    for a, b in zip(mine, theirs):
        host = re.sub(r'^(www|m)\.', '', claim['board'].lower())
        x, y = (a.get('boards') or {}).get(host, {}), (b.get('boards') or {}).get(host, {})
        # jobs: pages that answered both sides; pages: addresses both sides asked for
        both = [u for u in x if u in y and (claim['what'].startswith('pages') or (x[u] is not None and y[u] is not None))]
        pages += len(both)
        count = (lambda v: int(v is not None)) if claim['what'].startswith('pages') else int
        before, after = before + sum(count(x[u]) for u in both), after + sum(count(y[u]) for u in both)
    return (before, after) if pages else (None, None)


def improvements(claims, done, people_rows, spreads, kept=()):
    """The named things with their numbers: [{what, board, person, before, after, better, need}]; before is None when this run could not measure it. kept: the first run's rows, used for what this run did not repeat."""
    out = []
    for claim in claims:
        before = after = None
        if claim['person'] in done:
            m = done[claim['person']]
            before, after = (m['before'], m['after']) if claim['what'] == 'right jobs' else _measure(claim, people_rows[claim['person']]) if claim['person'] in people_rows else (None, None)
        if before is None:
            was = next((k for k in kept if (k['what'], k['person']) == (claim['what'], claim['person']) and k['before'] is not None), None)
            before, after = (was['before'], was['after']) if was else (None, None)
        if claim['what'] == 'right jobs':
            allowed = band(spreads.get(claim['person']))
            better, need = (lambda x, y, d=allowed: y - x > d), f'more than {allowed:g} more'
        else:
            better, need = MEASURES[claim['what'].split()[0]]
        out.append({**{k: claim[k] for k in ('what', 'board', 'person')}, 'before': before, 'after': after, 'better': before is not None and bool(better(before, after)), 'need': need})
    return out


def clip(text, limit=140):
    """A check's title holds 140 characters: a longer one ends at a whole word."""
    return text if len(text) <= limit else text[:limit - 1].rsplit(' ', 1)[0].rstrip(',;:') + '…'


def _jobs(number):
    return f"{number} right job{'' if number == '1' else 's'}"


def _thing(one):
    """One named thing as a sentence: 'jobindex.dk now gives 40 jobs, was 0'."""
    a, b = f"{one['before']:g}", f"{one['after']:g}"
    if one['what'].startswith('jobs'):
        return f"{one['board']} now gives {b} jobs, was {a}" if one['better'] else f"{one['board']} gives {b} jobs, was {a}"
    if one['what'].startswith('pages'):
        return f"{b} pages of {one['board']} can be read, was {a}"
    if one['what'] == 'right jobs':
        return f"{who(one['person'])} got {_jobs(b)}, was {a}"
    return f"the first relevant job comes after {b} seconds, was {a}"


EMPTIED_MIN = 3   # a person with this many right jobs or more, who then has none


def emptied(m):
    """Whether a person went from some right jobs to none. Why (3 Jan 2027, Coordinator session for the owner's "If it's green, we want to merge"): the usual difference is at least 7, so a person with 3 to 7 jobs who lost all of them read green."""
    return m['before'] >= EMPTIED_MIN and m['after'] == 0


def judge(done, spreads, things, nothing=False, emptied_before=()):
    """{colour, title, why, rows} from the numbers alone. colour: green | red | open (a named thing this run could not measure).
    done: {person: {before, after}} right jobs; things: improvements(); nothing: the PR says it moves nothing (`Moves: nothing (<why>)`), so it only has to harm nobody;
    emptied_before: the people who already went to none in the first run: none again is red, once is not decided."""
    rows, fell, doubt, dipped = [], [], [], False
    for one in things:
        if one['what'] != 'right jobs':
            label = one['what'][:1].upper() + one['what'][1:]
            rows.append((label, '?' if one['before'] is None else f"{one['before']:g}", '?' if one['before'] is None else f"{one['after']:g}", 'Not measured' if one['before'] is None else 'Better' if one['better'] else 'Not enough'))
    for person, m in sorted(done.items()):
        change, allowed = m['after'] - m['before'], band(spreads.get(person))
        dipped = dipped or change < 0
        gone = emptied(m)
        lost = -change > allowed or (gone and person in emptied_before)
        if gone and not lost:
            doubt.append(person)
        if lost:
            fell.append(f"{who(person)} went from {m['before']:g} to {_jobs(format(m['after'], 'g'))}")
        said = 'Lost too many' if lost else 'Look again' if gone else 'More' if change > allowed else 'Same' if change == 0 else 'Could be chance'
        rows.append((who(person), f"{m['before']:g}", f"{m['after']:g}", said))
    out = lambda colour, title, why: {'colour': colour, 'title': title, 'why': why, 'rows': rows}   # noqa: E731
    if fell:
        return out('red', f"Do not merge: {'; '.join(fell)}.", 'Red, because this is a bigger loss than two searches of the same person usually differ by, or all the right jobs were gone twice.')
    if not things and not nothing:
        return out('red', 'Do not merge: the PR does not say what it improves.', 'Red, because nothing can be checked. Add one line to the description, for example `Improves: jobs read from <board> 0 → pending (p18)`, and push.')
    unknown, flat = [t for t in things if t['before'] is None], [t for t in things if t['before'] is not None and not t['better']]
    if things and all(t['what'] == 'right jobs' for t in things) and any(t['better'] for t in things):
        flat, unknown = [], []   # right jobs: one person who gained is enough, the others only must not lose (owner, 14 Nov 2026)
    if flat:
        chance = ' A change this small can be chance.' if any(t['before'] != t['after'] for t in flat) else ''
        return out('red', f"Do not merge: no clear improvement. {'; '.join(_thing(t) for t in flat)}.", f"Red, because what the PR promises did not clearly improve. It needs {flat[0]['need']}.{chance}")
    if unknown:
        names = ', '.join(sorted({t['board'] or t['what'] for t in unknown}))
        return out('open', f'Not decided yet: this run could not measure {names}.', f'Neither green nor red: the old and the new version never both got the same page or number for {names}.')
    if doubt:
        return out('open', f"Not decided yet: {', '.join(who(p) for p in doubt)} went to 0 right jobs.", 'Neither green nor red: all the right jobs of a person were gone once. Gone again in the next run is red.')
    safe = 'Nobody lost more jobs than usual.' if dipped else 'Nobody lost jobs.'
    if not things:
        return out('green', f'Good to merge: no gain promised. {safe}', 'Green, because the PR says it moves nothing, and nobody lost more jobs than usual.')
    won = [t for t in things if t['better']]
    return out('green', f"Good to merge: {'; '.join(_thing(t) for t in won)}. {safe}", 'Green, because what the PR promises improved in the same search, and nobody lost more jobs than usual.')


def page(verdict):
    """The short table (four narrow columns, no sideways scrolling) and the one line on why."""
    lines = []
    if verdict['rows']:
        lines += ['| Who or what | Before | After | Result |', '|---|---|---|---|', *(f"| {' | '.join(row)} |" for row in verdict['rows']), '', 'People: how many right jobs each one got.', '']
    return '\n'.join(lines + [verdict['why']])
