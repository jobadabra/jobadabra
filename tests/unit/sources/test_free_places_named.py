"""The places a first search's board read leaves free go to the boards the AI names meanwhile, even once the boards read have given enough
relevant jobs, and a board that gave this person no relevant job comes after the ones not tried yet (src/sources/board_yield.py for_places).
Why (2 Dec 2026, benchmark rounds 44916785365 and 46038984376, Krakow chef): praca.pl, the proven board, gave 11 and 14 relevant jobs, so
the 5 free places took no named board (board_yield.ENOUGH) and Aplikuj.pl, 40 Krakow jobs on 15 Nov, was never read; in the other rounds
boards that gave 0 (horecapraca.pl reads all of Poland) took the places ahead of it."""
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from src.ai import board_ideas
from src.sources import careers, found_boards

_READER = careers.READER
_DATA = []


def setUpModule():   # no test here reaches a real model through a page read (guard: tests/unit/sources/test_found_boards_ai.py)
    careers.READER = None
    _DATA.append(tempfile.TemporaryDirectory())
    _DATA.append(mock.patch('src.paths.DATA', Path(_DATA[0].name)))
    _DATA[1].start()


def tearDownModule():
    careers.READER = _READER
    _DATA[1].stop()
    _DATA[0].cleanup()


SEARCH = {'role_keywords': ['kucharz'], 'locations': {'top_tier': ['krakow'], 'country_wide': [], 'abroad': []}}


def board(n):
    return {'name': f'Board {n}', 'host': f'b{n}.example', 'search_url': f'https://b{n}.example/?q={{role}}', 'countries': ['Poland'],
            'kinds': ['any'], 'source_kind': 'general'}


class FreePlacesTakeNamedBoards(unittest.TestCase):
    def read(self, kept, named, workers, first_gives=1):
        data, read = {'boards': kept}, []

        def read_board(board, search, fetch, route=None, early=False, show=None):
            read.append(board['host'])
            count = first_gives if board['host'] == 'b1.example' else 1
            return [{'title': 'Kucharz', 'url': f"https://{board['host']}/{n}"} for n in range(count)], 'ok', None

        def later():   # the AI names its boards once the first board's jobs are counted, as in Krakow's rounds (33 s)
            deadline = time.monotonic() + 5
            while data['boards'].get('b1.example', {}).get('relevant') != first_gives and time.monotonic() < deadline:
                time.sleep(0.01)
            return named
        with mock.patch.object(board_ideas, 'load', return_value=data), mock.patch.object(board_ideas, 'save'), \
                mock.patch.object(found_boards, 'read_board', read_board), mock.patch.object(found_boards, '_dead', return_value=set()), \
                mock.patch.object(found_boards.board_employers, 'note'), mock.patch('builtins.print'):
            found_boards.read(SEARCH, [board(1)], early=True, workers=workers, is_relevant=list, dead=set(), later=later)
        return read

    def test_named_boards_fill_the_free_places_after_enough_relevant_jobs(self):
        kept = {'b1.example': {'name': 'Board 1', 'last_read': '2026-11-26T10:00:00+00:00', 'jobs': 36, 'relevant': 11, 'state': 'ok'}}
        read = self.read(kept, [board(2), board(3)], workers=3, first_gives=11)
        self.assertEqual(sorted(read), ['b1.example', 'b2.example', 'b3.example'], 'the free places were left empty once 10 relevant jobs were in')

    def test_a_board_that_gave_none_comes_after_one_not_tried(self):
        kept = {'b2.example': {'name': 'Board 2', 'last_read': '2026-11-26T10:00:00+00:00', 'jobs': 94, 'relevant': 0, 'state': 'ok'}}
        read = self.read(kept, [board(2), board(3)], workers=2)
        self.assertEqual(read, ['b1.example', 'b3.example'], 'the board that gave this person no relevant job took the one free place')


if __name__ == '__main__':
    unittest.main()
