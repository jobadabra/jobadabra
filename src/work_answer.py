"""A work-permit or sponsorship question of an application kit is answered by the code from the person's one table, never by the AI from their saved text (owner, 21 Dec 2026).
The same lookup as the form fill's (app-core/src/work-answer.js), on the same cases: the AI only reads the question (PERMIT_RULE), the table is Nationality and the zone rows the app writes
with the work rights (desktop/lib/work-rights.js). Read by: src/ai/kit.py. Guarded by tests/unit/ai/test_work_answer.py."""

import json

from . import my_places, paths, work_rights
from .places import plain_words

FREELY, PERMIT, NEEDS = 'yes, freely', 'yes, with a permit', 'no, needs sponsorship'
ASKS = ('work_right', 'sponsorship', 'citizen_of')

SCHEMA = {'type': 'array', 'description': 'Every form question about the right to work or a visa, only read',
          'items': {'type': 'object', 'additionalProperties': False, 'required': ['field', 'asks', 'countries', 'searched', 'yes', 'no'],
                    'properties': {'field': {'type': 'string'}, 'asks': {'type': 'string', 'enum': ['work_right', 'sponsorship', 'citizen_of', 'other']},
                                   'countries': {'type': 'array', 'items': {'type': 'string'}}, 'searched': {'type': 'boolean'},
                                   'yes': {'type': 'string'}, 'no': {'type': 'string'}}}}

PERMIT_RULE = """- permit_asks: list every form question about the right to work or a visa, or whether the candidate is a citizen of countries it lists, in any language; only read it, the code answers it. asks: \
"work_right" when yes means the candidate may work there, "sponsorship" when yes means they need an employer's sponsorship or visa, "citizen_of" \
when yes means they are a citizen or national of one of the countries it lists (never residency or the right to work; worded in the negative, yes still \
means they are one), "other" for anything else about it. countries: the ISO 3166 alpha-2 codes of the countries the question is about; when it names none, those of the job's own \
location; [] when neither says. A question about the country the candidate lives in now (\"where you reside\", \"your current location\", \"country of residence\", in any words) is \
about that country, never the job's: countries = the country of the home address the profile states, named true; [] when it states none. A region such as the EU is every member country. searched: true only when every one of those countries is a \
country of the candidate's search places (given with the job). yes and no: the listed option that means yes and the one that means no, copied \
exactly; "Yes" and "No" in the form's language for a text box."""


def _right_in(code, table, searched):
    """What one country's row says: 'may', 'needs' or '' (the table cannot say). A permit counts only in the countries the person searches in."""
    row = next((each for each in table.get('rows') or [] if code in (each.get('codes') or [])), None)
    status = (row or {}).get('status') or (FREELY if code in (table.get('nationality') or []) else '')
    if status == FREELY or (status == PERMIT and searched):
        return 'may'
    return 'needs' if status == NEEDS else ''


def _citizen_of(codes, table):
    """Whether the saved nationality is one of `codes`; None with none saved, or with one citizenship listed and another not ("your most recent" is theirs to say)."""
    mine = table.get('nationality') or []
    among = sum(code in codes for code in mine)
    if not mine or (among and among < len(mine)):
        return None
    return among > 0


def from_table(read, table):
    """True (yes), False (no) or None when the table cannot say, the question is not one of the two, or its countries do not all agree."""
    codes = [str(code).strip().upper() for code in read.get('countries') or []]
    if read.get('asks') not in ASKS or not codes or not table:
        return None
    if read['asks'] == 'citizen_of':
        return _citizen_of(codes, table)
    rights = {_right_in(code, table, read.get('searched') is True) for code in codes}
    if len(rights) != 1 or '' in rights:
        return None
    return (rights == {'may'}) == (read['asks'] == 'work_right')


def apply(answers, reads, table, options):
    """The kit's answers with every read permit question taken from the table, in place. One the table cannot answer is left empty and marked for review.
    options: {field: the form's listed options}. -> the questions left for the person."""
    by_field = {read.get('field') or '': read for read in reads or [] if read.get('field')}
    left = []
    for item in answers:
        read = by_field.get(item.get('field'))
        if not read or item.get('category') == 'legal':   # a certification stays the person's
            continue
        if read.get('asks') not in ASKS:   # which permit, residency, a mix: the table answers none of them, so the draft is kept to check (Claude on #5108); the form fill still types nothing
            item['needs_review'] = True
            continue
        yes = from_table(read, table)
        said = str(read.get('yes' if yes else 'no') or '').strip() if yes is not None else ''
        listed = options.get(item['field'])
        if said and listed:
            said = next((option for option in listed if option.strip().lower() == said.lower()), '')
        item['answer'], item['needs_review'] = said, not said
        if not said:
            left.append(item.get('question') or item['field'])
    return left


def places_line():
    """The candidate's search places, for the reading's `searched`; '' when none are set."""
    try:
        search = json.loads((paths.CONFIG / 'search.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return ''
    words = plain_words(my_places.words(search))
    return f"Search places: {', '.join(words[:20])}\n" if words else ''


def settle(kit, options):
    """The drafted kit with its permit answers taken from the person's table; what the table cannot say is listed to check. No table written yet (an older app, a cloud run): the drafts stay, marked for review."""
    reads = kit.pop('permit_asks', None) or []
    table = work_rights.table()
    if table is None:
        fields = {read.get('field') for read in reads}
        for item in kit['answers']:
            item['needs_review'] = item['needs_review'] or (bool(item.get('field')) and item['field'] in fields)
        return
    kit['check_before_sending'] = list(kit.get('check_before_sending') or []) + apply(kit['answers'], reads, table, options)
