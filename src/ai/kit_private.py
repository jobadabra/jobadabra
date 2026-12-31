"""A kit drafted on our servers holds no answer to a private form question: the AI says which questions are private and their answers are blanked before anything is saved.
Owner, 31 Dec 2026 (relayed by the Coordinator session): answers to private questions are never stored on our servers. On the person's computer nothing changes: the
request and the kit are as before. A question the AI did not judge counts as private. Guard: tests/unit/engine/test_hosted_kit.py."""
import copy
import os

RULE = ('\n- private: true when the question asks about health, disability, ethnicity or race, religion or philosophical beliefs, sexual orientation or sex life, '
        'political opinions, trade-union membership, a criminal record, or genetic or biometric data, in whatever language; true when unsure. Write no such detail '
        'anywhere in your reply: not in an answer, the letter, the highlights or the checks.\n')


def hosted():
    """A run on our servers: it reads the person's answers from a file (src/hosted_kit.py)."""
    return bool(os.getenv('JOBADABRA_ANSWERS_FILE'))


def system(base):
    """The drafting instructions `base` (src/ai/kit.py SYSTEM), with RULE added on our servers."""
    return base + RULE if hosted() else base


def schema(base):
    """`base` with each answer's `private` flag on our servers; `base` itself elsewhere."""
    if not hosted():
        return base
    asked = copy.deepcopy(base)
    answer = asked['properties']['answers']['items']
    answer['properties']['private'] = {'type': 'boolean'}
    answer['required'].append('private')
    return asked


def blank(kit):
    """Empties each private or demographic answer of a hosted draft, and takes the flag off."""
    if not hosted():
        return
    for item in kit['answers']:
        if item.pop('private', True) or item.get('category') == 'demographic':
            item['answer'], item['needs_review'] = '', True
