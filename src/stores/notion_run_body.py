"""A form fill's field table as its Notion page holds it (app-core/src/extension-run-record.js runBlocks), read back into `fields.data`.

Why (A186, 22 Dec 2026): a fill wrote its table only into the page, so the window said "No field-by-field record" for every fill kept in Notion.
Read for one opened run only, never for a list. Guarded by tests/unit/stores/test_store_notion.py.
"""
from . import notion_rows as rows

LISTS = {'Left for you': 'left_for_you', 'Attached': 'attachments'}


def _cells(row):
    return [rows.plain_text(cell) for cell in (row.get('table_row') or {}).get('cells') or []]


def _field(cells):
    label, required, source, result, note = (cells + [''] * 5)[:5]
    return {'label': label, 'required': required == 'yes', 'source': '' if source == '—' else source,
            'outcome': 'filled' if 'filled' in result else 'left', 'confidence': 'low' if 'check:' in note else '', 'reason': note}


def read_data(blocks, children):
    """`blocks`: the run page's blocks; `children(id)`: a block's own. → {fields, left_for_you, attachments}, or None when the page has none."""
    found, heading = {}, ''
    for block in blocks:
        kind = block.get('type')
        if kind == 'heading_3':
            heading = rows.plain_text(block['heading_3'].get('rich_text'))
        elif kind == 'table' and heading == 'Field by field':
            table = [_cells(row) for row in children(block['id'])]
            found['fields'] = [_field(cells) for cells in table[1:] if cells]
        elif kind == 'bulleted_list_item' and heading in LISTS:
            found.setdefault(LISTS[heading], []).append(rows.plain_text(block[kind].get('rich_text')))
    return found or None
