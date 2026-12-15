"""Whether a company name on a job ad is a real employer: the AI judges each name once (src/ai/decide.py, kept per name), and a name it judged a test or
sample ad, or no employer at all, is never offered to the person as a site to read (src/sources/visits_portals.py unread_picks).
Why (owner, 15 Dec 2026): "Recommended next step" offered "Test int. jc.ai (Please do not apply! Bitte nicht bewerben! Veuillez ne pas postuler!)", a job board's own
test ad that the scout had taken from the employers seen on jobs.ch. Any language; no word list: a name the AI did not judge is kept, as before."""
from . import decide

TOPIC = 'employer-name'
ANSWERS = ('employer', 'test', 'not_employer')
TASK = ('A company name as a job ad gives it. Answer employer when it names a company or organisation that hires people; test when the ad is a '
        'test, sample or placeholder ad (it may say not to apply); not_employer when it is no employer at all (a job board, a recruiter\'s '
        'placeholder, a web page title).')


def not_employers(names, ask=True):
    """The names, lower-case, the AI judged a test ad or no employer (compare name.strip().lower()); a name it did not judge (no AI, busy, ask=False and
    not kept) is not in it."""
    items = {str(name).strip().lower(): str(name).strip() for name in names if str(name or '').strip()}
    if not items:
        return set()
    found = decide.decide(TOPIC, items, ANSWERS, TASK, floor=False, ask=ask) or {}
    return {key for key, answer in found.items() if key in items and answer in ('test', 'not_employer')}
