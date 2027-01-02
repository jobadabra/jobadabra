"""A score made while the Profile was in Notion stays current after the move: the move writes the same words as Markdown, with other spacing and escapes.
Guard: money. Without it every score counts as old after a move, and Re-score spends the person's AI credit for nothing (2 Jan 2027)."""
import json
import sqlite3
import unittest

from src.ai import score, score_old
from src.notion.client import Tracker
from src.profile_notes import without_notes
from src.stores.notion_blocks import to_markdown
from tests.unit.ai.test_score import fit


def _rich(text, **marks):
    return [{'type': 'text', 'plain_text': text, 'text': {'content': text}, 'annotations': marks}]


def _block(kind, text, **marks):
    return {'id': text, 'type': kind, kind: {'rich_text': _rich(text, **marks)}}


ROWS = [{'id': f'r{n}', 'type': 'table_row', 'table_row': {'cells': [_rich(cell) for cell in cells]}} for n, cells in enumerate((('Employer', 'Years'), ('Acme | North', '4 [part-time]')))]
PAGE = [_block('heading_1', 'Alex Example'), _block('paragraph', 'Carpenter, C# and a\\b, 5 * 3.'), _block('heading_2', 'Contact'), _block('bulleted_list_item', 'Phone: 000'),
        _block('heading_2', 'Goals'), _block('bulleted_list_item', 'Site lead [note]'), _block('bulleted_list_item', 'Close to home', bold=True), _block('numbered_list_item', 'First'),
        _block('quote', 'Calm teams'), _block('paragraph', '1. not a list'), {'id': 'table', 'type': 'table', 'has_children': True, 'table': {'has_column_header': True}},
        _block('heading_2', '🗣️ Languages'), _block('bulleted_list_item', 'English: C1 [language]')]
JOB = {'id': 1, 'title': 'Carpenter', 'description': 'Build stairs.', 'url': 'https://example.com/1'}


class Notion:
    def __init__(self, blocks):
        self.blocks = blocks

    def _children(self, block_id):
        return ROWS if block_id == 'table' else self.blocks


def in_notion(blocks=PAGE):
    return Tracker._page_text(Notion(blocks), 'page')


def moved(blocks=PAGE):
    return to_markdown(blocks, children=Notion(blocks)._children)


def scored(profile):
    db = sqlite3.connect(':memory:')
    db.row_factory = sqlite3.Row
    db.executescript(score.SCORES_TABLE)
    db.execute('INSERT INTO scores (job_id, scorer_version, input_hash, model, created_at, data_json) VALUES (1, ?, ?, ?, ?, ?)',
               (score.SCORER_VERSION, score.input_hash(JOB, None, score.scoring_profile(profile)), 'm', '2027-01-01', json.dumps(fit(80))))
    return db


class ScoreAfterMove(unittest.TestCase):
    def test_a_score_from_before_the_move_is_current(self):
        self.assertNotEqual(in_notion(), moved())
        db = scored(in_notion())
        self.assertEqual(score_old.old_ids(db, [JOB], moved()), set())
        self.assertEqual(score.queue(db, [JOB], moved(), scope='old'), [])

    def test_a_score_from_after_the_move_is_current(self):
        db = scored(moved())
        self.assertEqual(score_old.old_ids(db, [JOB], moved()), set())
        self.assertEqual(score.queue(db, [JOB], moved(), scope='old'), [])

    def test_the_notes_the_move_adds_change_nothing(self):
        stored = moved() + '\n\n## Notes from Notion\n\nA recruiter said 100.\n\n### Their heading\n\nMore.'
        self.assertEqual(score_old.old_ids(scored(in_notion()), [JOB], without_notes(stored)), set())
        self.assertEqual(score_old.old_ids(scored(stored), [JOB], without_notes(stored)), {1}, 'scored with the notes inside: really old')

    def test_a_changed_profile_still_makes_the_score_old(self):
        changed = [*PAGE, _block('bulleted_list_item', 'French: B2 [language]')]
        for before in (in_notion(), moved()):
            self.assertEqual(score_old.old_ids(scored(before), [JOB], moved(changed)), {1})
            self.assertEqual(score_old.old_ids(scored(before), [JOB], in_notion(changed)), {1})
            self.assertEqual(score.queue(scored(before), [JOB], moved(changed), scope='old'), [JOB])


if __name__ == '__main__':
    unittest.main()
