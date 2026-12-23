"""What each answer of an application kit rests on: the saved fact and its line, asked with the kit (kit.py) and taken off it again before anyone can save it.

Invariant: a line is the person's own text, so it goes to one private file of the app on this computer (JOBADABRA_KIT_ORIGINS_FILE, desktop/lib/answer-chain.js reads it) and nowhere
else: never the kit in the store (it may be Notion), a log or a run's result. A run without the file (a cloud run, CI) drops them. Guard: tests/unit/ai/test_kit_origins.py.
"""
import hashlib
import json
import os

# The page's own list (app-core/src/answer-facts.js FACT_KEYS), without the kit itself.
FACTS = ('work_permit', 'sponsorship', 'home_location', 'relocation', 'work_mode', 'languages', 'salary', 'notice_period', 'start_date', 'office_commitment',
         'years_experience', 'employment_history', 'education', 'links', 'referral_source', 'job_source', 'employee_of_this_company', 'relatives_at_this_company',
         'contact', 'other_saved', 'none')

FIELDS = {
    'fact': {'type': 'string', 'enum': list(FACTS), 'description': 'The saved fact the answer rests on; "none" when nothing saved states it'},
    'source': {'type': 'string', 'description': 'The one line the answer rests on, copied word for word from the profile, standard answers or CV, at most 160 characters; "" when fact is none'},
}

RULE = """- fact and source of each answer: fact = the saved fact it rests on, one of the listed keys (employment_history for an answer about their experience; other_saved for a \
stated fact no key names; none when nothing saved states it, as for why this company). source = the one line that states it, copied word for word from the profile, the \
standard answers or the CV, never from the posting and never reworded; "" when fact is none. They only record where the answer came from: they never change the answer."""


def take(kit):
    """Removes fact and source from every answer of the kit just drafted. -> [(answer dict, its text as drafted, fact, source)] for keep()."""
    return [(item, item.get('answer'), str(item.pop('fact', '') or ''), str(item.pop('source', '') or '')) for item in kit.get('answers') or []]


def keep(taken, url, model, system):
    """Adds one kit's origins to the app's private file, when this run has one. An answer our own rules replaced after the draft says so instead of the draft's line. Never fails a kit."""
    path = os.environ.get('JOBADABRA_KIT_ORIGINS_FILE', '')
    if not path:
        return
    answers = []
    for item, drafted, fact, source in taken:
        ours = item.get('answer') != drafted
        answers.append({'field': item.get('field') or '', 'question': item.get('question') or '', 'answer': item.get('answer') or '',
                        'fact': '' if ours else fact, 'quote': '' if ours else source, **({'note': 'set by the work permit rules, not by the AI'} if ours else {})})
    line = json.dumps({'url': url, 'model': model, 'prompt': hashlib.sha256(system.encode('utf-8')).hexdigest()[:8], 'answers': answers}, ensure_ascii=False)
    try:
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600), 'a', encoding='utf-8') as file:
            file.write(line + '\n')
    except OSError as error:   # the record is a bonus: the kit is saved without it
        print(f'Kit origins not kept: {type(error).__name__}')
