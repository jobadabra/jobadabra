"""A first press's local boards get Claude's slots first, the board web search last, and there are 4 slots (owner, 27 Oct 2026: "I'd like all of
them in parallel. Web search, combined with more AI slots, combined with local boards first..."). Rerun 40450152414: with 2 slots the board reads'
AI calls waited 13-24 s each while the web search held one slot for ~25 s, and jobup.ch (p4's only local jobs) was still open at the 67 s cut."""
import re
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from src.ai import slots
from src.ai.providers import claude_code
from src.sources import careers

ROOT = Path(__file__).resolve().parents[3]
_READER = careers.READER


def setUpModule():   # the guard in tests/unit/sources/test_found_boards_ai.py: no page read reaches a real model from this file
    careers.READER = None


def tearDownModule():
    careers.READER = _READER


def _queue(gate, levels):
    """The order in which callers at these levels get the one slot, all of them queued while it is held."""
    got, threads, lock = [], [], threading.Lock()
    with gate:
        for n, level in enumerate(levels):
            def take(level=level, n=n):
                with slots.priority(level), gate:
                    with lock:
                        got.append(n)
            thread = threading.Thread(target=take)
            thread.start()
            threads.append(thread)
            deadline = time.monotonic() + 2
            while gate.waiting() < n + 1 and time.monotonic() < deadline:   # queued in this order
                time.sleep(0.005)
    for thread in threads:
        thread.join(5)
    return got


class TheSlotsServeTheFirstPressFirst(unittest.TestCase):
    def test_a_local_board_read_goes_before_an_ordinary_call_and_the_web_search_last(self):
        order = _queue(slots.Slots(1), [slots.LATER, slots.NORMAL, slots.FIRST, slots.NORMAL])
        self.assertEqual(order, [2, 1, 3, 0], 'FIRST, then NORMAL in arrival order, the web search (LATER) last')

    def test_no_slot_is_held_by_a_caller_that_raised(self):
        gate = slots.Slots(1)
        with self.assertRaises(ValueError), gate:
            raise ValueError
        with gate:
            pass

    def test_a_pool_thread_keeps_the_level_of_the_caller_that_carried_it(self):
        with slots.priority(slots.FIRST), ThreadPoolExecutor(1) as pool:
            self.assertEqual(pool.submit(slots.carry(slots.level)).result(), slots.FIRST)
            self.assertEqual(pool.submit(slots.level).result(), slots.NORMAL, 'not carried: an ordinary call')

    def test_claude_code_has_four_slots_and_the_reason(self):
        self.assertEqual(claude_code.PARALLEL, 4)
        line = next(line for line in (ROOT / 'src/ai/providers/claude_code.py').read_text().splitlines() if line.startswith('PARALLEL ='))
        self.assertIn('Why (', line + ' ' + (ROOT / 'src/ai/providers/claude_code.py').read_text().split(line)[1].splitlines()[1])
        self.assertIsInstance(claude_code.ClaudeCode._slots, slots.Slots)


class TheFirstPressMarksItsCalls(unittest.TestCase):
    """The call sites: the slice's board reader and its proposal FIRST (with every board read's pool thread), the board web search LATER."""
    def source(self, name):
        return (ROOT / 'src' / name).read_text()

    def test_the_slices_board_reader_and_proposal_go_first(self):
        # since lanes 4a (#3826) a first run's own board list is read in the boards' lane, at the level the slice gave it
        self.assertRegex(self.source('sources/boards_first.py'), r'self\._listed\(listed\), slots\.FIRST\)')
        self.assertRegex(self.source('first_jobs.py'), r'pool\.submit\(slots\.carry\(.*board_ideas\.ideas')

    def test_a_board_reads_pool_threads_carry_the_callers_level(self):
        self.assertIn('pool.submit(slots.carry(one_or_spare), read_item)', self.source('sources/found_boards.py'))

    def test_the_web_search_waits_behind_every_other_call(self):
        self.assertIn("slots.carry(search, slots.LATER)", self.source("sources/board_web.py"))

    def test_the_web_search_starts_before_the_employers_are_picked_and_the_proposal_after(self):
        body = self.source('daily_search.py')
        searching = body[body.index('def search('):]
        self.assertLess(searching.index('start_sources('), searching.index('plan_sources('))
        self.assertLess(searching.index('plan_sources('), searching.index('start_proposal('), '#2913: the proposal waits for the employers')
        self.assertLess(body.index('board_web.early('), body.index('def start_proposal('), 'the web search stays in start_sources, at second 0')
        self.assertEqual(len(re.findall(r'board_web\.early\(', body)), 1, 'started once')


POOL_CALL = re.compile(r'\b(pool|executor|_worker)\.(submit|map)\(\s*(?!slots\.carry\()([\w.]+)')
# Pools whose work never reaches a slot, or never runs under a FIRST or LATER caller: (file, the function handed to the pool) -> why.
NO_CARRY = {
    ('src/scout_run.py', 'check'): 'the scout runs after the slice, always at NORMAL (at its 500-line limit)',
    ('src/scout_index.py', 'first'): 'the central scout, on CI, always at NORMAL',
    ('src/scout_notion.py', 'check'): 'Notion feed rows, no AI',
    ('src/doctor.py', '_safe'): 'the doctor screen, no search',
    ('src/stores/move_flight.py', 'fetch'): 'the move\'s reads and uploads, no AI',
    ('src/stores/job_page.py', 'stores.applications.sections'): 'store reads, no AI',
    ('src/stores/job_page.py', 'stores.events.list'): 'store reads, no AI',
    ('src/stores/job_page.py', 'stores.interviews.list'): 'store reads, no AI',
    ('src/notion/client.py', 'call'): 'Notion API calls, no AI',
    ('src/sources/render.py', 'stop'): 'the page renderer thread, no AI',
    ('src/sources/render.py', '_render'): 'the page renderer thread, no AI',
}


class EveryPoolCarriesItsCallersLevel(unittest.TestCase):
    """gitar on #2235: a board read's title and place calls ran in title_triage's and place_triage's own pools, whose threads start at NORMAL,
    so the slice's FIRST was lost for most of its AI calls. A pool thread takes its caller's level only through slots.carry()."""
    def test_every_pool_on_the_search_path_carries_the_level(self):
        found = {}
        for path in sorted((ROOT / 'src').rglob('*.py')):
            for n, line in enumerate(path.read_text().splitlines(), 1):
                for match in POOL_CALL.finditer(line):
                    found[(path.relative_to(ROOT).as_posix(), match.group(3))] = n
        self.assertIn(('src/scout_run.py', 'check'), found, 'positive control: the pattern sees a pool call')
        missing = sorted(f'{path}:{n} {fn}' for (path, fn), n in found.items() if (path, fn) not in NO_CARRY)
        self.assertEqual(missing, [], "wrap the pool's function in slots.carry(...), or list it in NO_CARRY with why it never needs the level")
        self.assertEqual(sorted(set(NO_CARRY) - set(found)), [], 'a NO_CARRY entry whose pool is gone')

    def test_every_readers_title_calls_ask_at_one_titles_level_whatever_level_the_reader_has(self):
        """Owner, 5 Nov 2026 ("One clear order first"): no source's title calls queue ahead of another's. A board read's page reads keep FIRST (src/first_jobs.py);
        its titles are asked by the one queue's workers at TITLES (src/ai/title_queue.py), ordered by distance, not by who asks.
        Why TITLES, not NORMAL (lanes 4b-1, 11 Nov 2026): title batches took a slot after the page- and link-kind calls (src/ai/slots.py)."""
        import json
        import tempfile
        from types import SimpleNamespace
        from unittest import mock

        from src.ai import title_triage
        levels = []

        def create(**kwargs):
            levels.append(slots.level())
            return SimpleNamespace(content=[SimpleNamespace(type='text', text=json.dumps({'fit': [1]}))], usage=SimpleNamespace(input_tokens=1, output_tokens=1))
        client = SimpleNamespace(messages=SimpleNamespace(create=create))
        with mock.patch.object(title_triage, 'STORE', Path(tempfile.mkdtemp()) / 't.json'), slots.priority(slots.FIRST):
            title_triage.decide(['Lagerist', 'Staplerfahrer'], {'role_keywords': ['warehouse']}, client)
        self.assertTrue(levels, 'positive control: the AI was asked')
        self.assertEqual(set(levels), {slots.TITLES}, "each batch is asked by the queue's worker, at one level for every reader")


class TitlesTakeTheNextFreeSlot(unittest.TestCase):
    def test_a_title_batch_goes_before_a_board_read_a_score_and_a_page_kind_call(self):
        """Lanes 4b-1 (11 Nov 2026): p10 left 81 titles waiting at 116 s while page- and link-kind calls (NORMAL) ran to 118 s. sa's local p10 search the same day,
        titles behind the boards' reads (FIRST) and the scores: two title batches asked at 23-26 s waited 42 s for a slot; a batch judges ~30 jobs in a 3-9 s call."""
        order = _queue(slots.Slots(1), [slots.NORMAL, slots.SCORE, slots.FIRST, slots.TITLES, slots.NORMAL])
        self.assertEqual(order, [3, 2, 1, 0, 4], 'the titles, then the first boards\' read, then the score, then the navigation calls in arrival order')


class SlotLog(unittest.TestCase):
    """JOBADABRA_SLOT_LOG=1: one run-log line per slot taken, the measure for the slots' order (sf 2/8, 10 Nov 2026); off by default; numbers only."""

    def taken(self, env, rank):
        from unittest import mock
        with mock.patch.dict('os.environ', env), mock.patch('builtins.print') as said, slots.priority(slots.SCORE), slots.ranked(rank), slots.Slots(2):
            pass
        return [call.args[0] for call in said.call_args_list]

    def test_on_it_says_the_ticket_wait_and_start_with_numbers_only(self):
        lines = self.taken({'JOBADABRA_SLOT_LOG': '1'}, (0, 12.5, 'Lyon, France'))
        self.assertEqual(len(lines), 1)
        self.assertRegex(lines[0], r'^Slot: SCORE rank \(0, 12\.5, \?\) arrival 0 waited \d+\.\d s started at \d+\.\d s \(1/2 busy\)$')
        self.assertNotIn('Lyon', lines[0], 'no job value in the run log')

    def test_a_line_that_cannot_be_written_neither_fails_the_call_nor_keeps_its_slot(self):
        from unittest import mock
        pool = slots.Slots(1)
        with mock.patch.dict('os.environ', {'JOBADABRA_SLOT_LOG': '1'}), mock.patch('builtins.print', side_effect=BrokenPipeError):
            with pool:
                pass
        self.assertEqual(pool.free, 1, 'the slot is back')

    def test_off_by_default(self):
        self.assertEqual(self.taken({'JOBADABRA_SLOT_LOG': ''}, ()), [])

if __name__ == '__main__':
    unittest.main()
