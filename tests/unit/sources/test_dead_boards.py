"""A board address that does not exist takes no place, and a stand-in must fit the person's work (2 Jan 2027, random draws #5609/#5542: four made-up
Bulgarian addresses held every place, and a babysitting site stood in for a board that refused a science search). No AI, DNS or live site."""
import socket
import unittest
import urllib.error
from unittest import mock

from src import first_jobs
from src.ai import board_ideas
from src.sources import board_check, board_later, careers, found_boards

_READER = careers.READER
SEARCH = {'role_keywords': ['chemist'], 'locations': {'top_tier': ['Sofia'], 'country_wide': [], 'abroad': []}}


def board(n, **more):
    return {'name': f'Board {n}', 'host': f'b{n}.example', 'search_url': f'https://b{n}.example/?q={{role}}', 'countries': ['Bulgaria'],
            'kinds': ['any'], 'source_kind': 'general', **more}


def tearDownModule():
    careers.READER = _READER


class Address(unittest.TestCase):
    def test_an_address_with_a_space_is_no_board(self):
        self.assertIsNone(board_ideas.valid({'name': 'M', 'search_url': 'https://manpower bulgaria.com/?q={role}'}))
        self.assertEqual(board_ideas.valid({'name': 'M', 'search_url': 'https://jobs.bücher-1.bg/?q={role}'})['host'], 'jobs.bücher-1.bg')

    def kind(self, answers):
        """What the check says after the read failed to resolve b1.example; answers: what each next look-up finds, per host."""
        def fetch(url):
            raise careers.NameNotResolved('not a public web address')
        with mock.patch.object(careers, 'READER', object()), mock.patch.object(careers, '_address', side_effect=lambda host: answers.get(host, 'ok')):
            return board_check.kind(board(1), fetch)[0]

    def test_gone_only_when_asked_again_it_still_does_not_resolve_and_this_computer_is_online(self):
        self.assertEqual(self.kind({'b1.example': 'unresolved'}), 'gone')
        self.assertIsNone(self.kind({}), 'the second look-up found it: one bad moment')
        self.assertIsNone(self.kind({'b1.example': 'unresolved', board_check.ALWAYS_THERE: 'unresolved'}), 'nothing resolves: this computer is offline')

    def test_the_same_for_a_failed_look_up_the_fetch_reports(self):
        def fetch(url):
            raise urllib.error.URLError(socket.gaierror(8, 'nodename'))
        for offline, said in ((False, 'gone'), (True, None)):
            with mock.patch.object(careers, 'READER', object()), \
                    mock.patch.object(careers, '_address', side_effect=lambda host: 'unresolved' if offline or host == 'b1.example' else 'ok'):
                self.assertEqual(board_check.kind(board(1), fetch)[0], said)

    def test_the_name_asked_again_is_the_one_that_was_fetched(self):
        www = {**board(1), 'search_url': 'https://www.b1.example/?q={role}'}   # the board's identity has no www
        def fetch(url):
            raise careers.NameNotResolved('not a public web address')
        with mock.patch.object(careers, 'READER', object()), \
                mock.patch.object(careers, '_address', side_effect=lambda host: 'unresolved' if host == 'www.b1.example' else 'ok'):
            self.assertEqual(board_check.kind(www, fetch)[0], 'gone')


class StandIn(unittest.TestCase):
    def test_a_board_with_no_record_for_the_work_does_not_stand_in(self):
        own = [board(n) for n in range(1, 8)]
        shared = [board(20, rank=0), board(21, rank=3.0, rank_fit70=0), board(2, rank=0)]
        merged = board_ideas._merge(own, shared)
        seen = {}
        with mock.patch.object(board_ideas, 'proven', return_value=[]), mock.patch.object(first_jobs, '_wait_early', return_value=True), \
                mock.patch.object(first_jobs, '_proposed', return_value=merged), \
                mock.patch.object(found_boards, 'read', side_effect=lambda search, top, **kw: seen.update(kw) or []), \
                mock.patch.dict('os.environ', {'JOBADABRA_FIXTURE_DIR': ''}):
            first_jobs.board_jobs(say=lambda words: None, search=SEARCH)
        hosts = [b['host'] for b in seen['spare']]
        self.assertIn('b21.example', hosts)   # it gave this work jobs in its places
        self.assertIn('b7.example', hosts)    # the AI named it for this work
        self.assertNotIn('b20.example', hosts)


class Places(unittest.TestCase):
    def test_a_board_that_does_not_exist_and_has_no_stand_in_leaves_its_place_to_one_named_later(self):
        careers.READER = None

        def read_board(b, search, fetch, route=None, early=False, show=None):
            if b['host'] == 'b1.example':
                return [], 'gone', None
            return [{'title': 'Chemist', 'url': f"https://{b['host']}/1"}], 'ok', None
        said = []
        with mock.patch.object(board_ideas, 'load', return_value={'boards': {}}), mock.patch.object(board_ideas, 'save'), \
                mock.patch.object(found_boards, 'read_board', read_board), mock.patch.object(found_boards, '_dead', return_value=set()), \
                mock.patch.object(found_boards.board_employers, 'note'), mock.patch('builtins.print', side_effect=lambda *a, **k: said.append(' '.join(map(str, a)))):
            jobs = found_boards.read(SEARCH, [board(1), board(2)], early=True, workers=2, is_relevant=list, dead=set(),
                                     later=lambda: __import__('time').sleep(0.3) or [board(3)])
        self.assertIn('https://b3.example/1', [job['url'] for job in jobs], said)


if __name__ == '__main__':
    unittest.main()
