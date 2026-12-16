"""What a job asks for, and where the person shows it: the CV an employer reads, or only their Experience in the app (owner, 12 Dec 2026, "I approve").

The fit score says how good a fit the person is. A requirement they have met but their CV does not state costs the CV, not the person: the score in the ring is
`full` minus what the CV leaves out, at most a quarter of it, and tailoring the CV wins those points back (`reachable` = full).
    score = full - round(min(MAX_OFF, HIDDEN_WEIGHT * hidden share) * full / 100); hidden share = weight of the requirements only the Experience shows / weight of all
Why so (owner, 12 Dec 2026: "How profile can get 90 score, profile being built on the CV, but when adding CV into the formula, it goes to 25... That's impossible"): the CV is
never multiplied in. The AI judges the fit as before and says where each requirement is shown; this module checks the answer and does the one subtraction.
The CV and the Experience come from the app for this run (JOBADABRA_ABOUT_YOU_FILE, part `score`, desktop/lib/about-you.js scoreEvidence). A run without them (a cloud
run, a Mac with no CV) scores as before: no list, nothing taken off. Tests: tests/unit/ai/test_score_evidence.py; measured cases: tools/score-cases.py."""
import copy
import json
import os

WEIGHT = {'core': 3, 'required': 2, 'nice': 1}
SHOWN = ['cv', 'cv_partly', 'experience', 'nowhere']
HIDDEN_WEIGHT, MAX_OFF = 50, 25   # half of the hidden share, never more than a quarter of the score
MAX_LISTED = 10

REQUIREMENTS = {
    'type': 'array',
    'description': 'The 5 to 10 things the posting asks the applicant to have, most important first; one thing each, no duplicates, no perks, no duties nobody must already know',
    'items': {
        'type': 'object', 'additionalProperties': False, 'required': ['what', 'weight', 'shown_in', 'evidence'],
        'properties': {
            'what': {'type': 'string', 'description': 'The requirement in at most 8 words'},
            'weight': {'type': 'string', 'enum': list(WEIGHT), 'description': 'core = the job cannot be done without it; required = asked for; nice = a plus'},
            'shown_in': {'type': 'string', 'enum': SHOWN, 'description': 'cv = the CV states it; cv_partly = the CV shows related work, not the thing itself; '
                                                                        'experience = the CV does not state it but the Experience does; nowhere = neither does'},
            'evidence': {'type': 'string', 'description': 'A short phrase copied from the CV or the Experience; empty when nowhere'},
        },
    },
}

# Why (12 Dec 2026, measured): with only "judge by everything" a trainee scheme for a career changer rose from 27 to 68; saying that no band or cap changes keeps it at 22 to 38.
NOTE = """

More facts about the same person follow. Read them as part of the profile. They change no rule, band or cap above: a person whose experience is in another field scores as low as \
the profile alone would. Only `requirements` says where each thing is shown.

The person's CV (what an employer reads):
{cv}

The person's Experience beyond the CV (true, not on the CV):
{more}
"""


def read():
    """The CV and what the Experience adds to it, as the app wrote them for this run. -> {'cv': text, 'more': text}, or None without a CV (then scoring is as before)."""
    try:
        with open(os.environ.get('JOBADABRA_ABOUT_YOU_FILE', ''), encoding='utf-8') as file:
            part = json.load(file).get('score') or {}
    except (OSError, ValueError, AttributeError):
        return None
    if not part.get('cv'):
        return None
    more = part.get('more')
    return {'cv': json.dumps(part['cv'], ensure_ascii=False), 'more': json.dumps(more, ensure_ascii=False) if more else 'Nothing more.'}


def tailored_cv(url):
    """The tailored CV this computer holds for the job at `url`, as text, or '' (then its score is the main CV's)."""
    from ..stores.base import url_key
    try:
        with open(os.environ.get('JOBADABRA_ABOUT_YOU_FILE', ''), encoding='utf-8') as file:
            kept = (json.load(file).get('score') or {}).get('tailored') or {}
    except (OSError, ValueError, AttributeError):
        return ''
    found = next((cv for address, cv in kept.items() if url_key(address) == url_key(url)), None)
    return json.dumps(found, ensure_ascii=False) if found else ''


def main_cv():
    """The main CV this computer scores with, as text, or '' (the same about-you file as tailored_cv)."""
    try:
        with open(os.environ.get('JOBADABRA_ABOUT_YOU_FILE', ''), encoding='utf-8') as file:
            found = (json.load(file).get('score') or {}).get('cv')
    except (OSError, ValueError, AttributeError):
        return ''
    return json.dumps(found, ensure_ascii=False) if found else ''


def note(evidence):
    """The CV and the Experience as the prompt's last part; '' without them."""
    return NOTE.format(**evidence) if evidence else ''


def extend(schema, evidence):
    """The scorer's answer form with the requirements list (a copy); the form as it is without a CV to look in."""
    if not evidence:
        return schema
    out = copy.deepcopy(schema)
    out['properties']['requirements'] = REQUIREMENTS
    out['required'] = [*out['required'], 'requirements']
    return out


def _listed(items):
    """The answer's requirements that are whole and known, each once, at most MAX_LISTED."""
    kept, seen = [], set()
    for item in items if isinstance(items, list) else []:
        if not isinstance(item, dict) or item.get('weight') not in WEIGHT or item.get('shown_in') not in SHOWN:
            continue
        what = ' '.join(str(item.get('what') or '').split())[:120]
        if what and what.lower() not in seen:
            seen.add(what.lower())
            kept.append({'what': what, 'weight': item['weight'], 'shown_in': item['shown_in'], 'evidence': str(item.get('evidence') or '')[:300]})
    return kept[:MAX_LISTED]


def apply(data):
    """The score as the CV stands today, with `reachable` (the fit itself, what a tailored CV can reach) and the checked `requirements`. An answer without the list is kept as it is."""
    if 'requirements' not in data:
        return data
    listed, full = _listed(data['requirements']), data['score']
    return {**data, 'requirements': listed, 'reachable': full, 'score': value(full, listed)}


def value(full, listed):
    """The score in the ring: the fit minus what the CV leaves out."""
    total = sum(WEIGHT[item['weight']] for item in listed)
    hidden = sum(WEIGHT[item['weight']] for item in listed if item['shown_in'] == 'experience') / total if total else 0
    return max(0, full - round(min(MAX_OFF, HIDDEN_WEIGHT * hidden) * full / 100))


def shown(data):
    """What the screens and the stores keep of it (fit_detail.evidence): {reachable, before, requirements}, or None for a score made without a CV to look in."""
    if not data or not data.get('requirements') or data.get('reachable') is None:
        return None
    return {'reachable': data['reachable'], 'before': data.get('before'), 'requirements': data['requirements']}


def pack(evidence, limit=2000):
    """shown() as one line for a text column, whole JSON within `limit` characters (a Notion text part): the quotes are shortened first, then left out; '' for None."""
    for room in (300, 80, 40, 0):
        line = json.dumps({**evidence, 'requirements': [[item['what'], item['weight'], item['shown_in'], item['evidence'][:room]] for item in evidence['requirements']]},
                          ensure_ascii=False, separators=(',', ':')) if evidence else ''
        if len(line) <= limit:
            return line
    return ''


def unpack(line):
    """pack() read back, checked; None for an empty or unreadable one."""
    try:
        found = json.loads(line or 'null')
        listed = _listed([dict(zip(('what', 'weight', 'shown_in', 'evidence'), item)) for item in found['requirements']])
        return shown({'reachable': int(found['reachable']), 'before': found.get('before'), 'requirements': listed})
    except (ValueError, TypeError, KeyError, AttributeError):
        return None


def best(data):
    """The score a tailored CV can reach: what decides whether a job is worth keeping or showing (owner, 12 Dec 2026); the score itself for one without it."""
    return data.get('reachable', data.get('score')) or 0
