"""A form fill's field table as its Notion page holds it (app-core/src/extension-run-record.js runBlocks), read back into `fields.data`.

Why (A186, 22 Dec 2026): a fill wrote its table only into the page, so the window said "No field-by-field record" for every fill kept in Notion.
Read for one opened run only, never for a list. Guarded by tests/unit/stores/test_store_notion.py.
"""
import json
import re

from . import notion_rows as rows

LISTS = {'Left for you': 'left_for_you', 'Attached': 'attachments'}


# The two rules of app-core/src/fill-values.js: a box asking for a secret, or a value shaped like a key, is never read back.
SECRET_LABEL = re.compile(r'passw|passcode|passwort|kennwort|mot de passe|contraseña|senha|parol|пароль|one.?time|\botp\b|verification code|security code|\bpin\b|secret|token|api.?key|\bcvv\b|\bcvc\b|\biban\b'
                          r'|captcha|passport.{0,4}(?:no\b|num|n°|nr)|identity (?:card|number)|national id|social security|\bssn\b|\bahv\b|\bavs\b|national insurance|tax (?:id|number)|bank (?:account|details)|account number|sort code|routing number|card number|\bbic\b|steuernummer|steuer-?id|sozialversicherung|ausweisnummer|kontonummer|sécurité sociale|numéro de (?:passeport|compte|carte)', re.I)
KEY_LIKE = re.compile(r'[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?|(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9_+/=-]{24,}')


def kept_value(label, value):
    """A value fit to show beside `label` (at most 2000 characters), from a page's own data; None for a secret or nothing."""
    text = str(value if value is not None else '').strip()
    return None if not text or SECRET_LABEL.search(label or '') or KEY_LIKE.fullmatch(text) else text[:2000]


def _answers(code):
    """{field label: the answer the fill gave} from the page's "Debug data" JSON; {} when it is cut or unreadable."""
    try:
        debug = json.loads(''.join(code))
        given = {a.get('field'): a.get('value') for a in debug.get('answers') or []}
        return {f.get('label'): given[f.get('field')] for f in debug.get('form') or [] if f.get('field') in given}
    except (ValueError, AttributeError, TypeError):
        return {}


def _cells(row):
    return [rows.plain_text(cell) for cell in (row.get('table_row') or {}).get('cells') or []]


def _field(cells):
    label, required, source, result, note = (cells + [''] * 5)[:5]
    return {'label': label, 'required': required == 'yes', 'source': '' if source == '—' else source,
            'outcome': 'filled' if 'filled' in result else 'left', 'confidence': 'low' if 'check:' in note else '', 'reason': note}


def read_data(blocks, children):
    """`blocks`: the run page's blocks; `children(id)`: a block's own. → {fields, left_for_you, attachments}, or None when the page has none."""
    found, heading, code = {}, '', []
    for block in blocks:
        kind = block.get('type')
        if kind == 'heading_3':
            heading = rows.plain_text(block['heading_3'].get('rich_text'))
        elif kind == 'table' and heading == 'Field by field':
            table = [_cells(row) for row in children(block['id'])]
            found['fields'] = [_field(cells) for cells in table[1:] if cells]
        elif kind == 'code' and heading == 'Debug data':
            code.extend(part.get('plain_text') or part.get('text', {}).get('content', '') for part in block['code'].get('rich_text') or [])
        elif kind == 'bulleted_list_item' and heading in LISTS:
            found.setdefault(LISTS[heading], []).append(rows.plain_text(block[kind].get('rich_text')))
    answers = _answers(code) if code else {}
    for field in found.get('fields') or []:
        value = kept_value(field['label'], answers.get(field['label'])) if field['outcome'] == 'filled' else None
        if value is not None:
            field['value'] = value
    return found or None
