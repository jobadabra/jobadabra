"""Guard: release (tools/check.py --part) — the two-part Windows job hands run-part.mjs exactly the files an unsplit run names, and a small pick is part 1's alone; without it a picked test can run in no part."""
import importlib.util
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
_spec = importlib.util.spec_from_file_location('check', ROOT / 'tools/check.py')
check = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(check)


def listed(picked, part, app_only=True):
    """(the runner's part, the files or globs in its list) of a desktop part run; None when that part has nothing to do."""
    planned = check.commands('desktop', False, 'node', 'npm', picked, app_only, part)
    if not planned:
        return None
    command = planned[-1][1]
    return command[2], json.loads(Path(command[3]).read_text())


class Parts(unittest.TestCase):
    def test_a_small_pick_runs_whole_in_part_one_and_part_two_has_nothing(self):
        picked = [f'test/unit/x{n}.test.js' for n in range(check.SMALL_PICK - 1)]
        self.assertEqual(check.part_files(picked, '1/2'), len(picked))
        self.assertEqual(check.part_files(picked, '2/2'), 0)
        self.assertEqual(listed(picked, '1/2'), ('1/1', picked))
        self.assertIsNone(listed(picked, '2/2'))

    def test_a_large_pick_gives_both_parts_the_same_whole_list_to_cut(self):
        picked = [f'test/unit/x{n}.test.js' for n in range(check.SMALL_PICK)]
        for part in ('1/2', '2/2'):
            self.assertEqual(listed(picked, part), (part, picked))

    def test_a_full_run_names_what_the_unsplit_run_names_and_lints_once(self):
        folder = ROOT / 'desktop'
        self.assertEqual(listed('all', '2/2', app_only=False), ('2/2', check.desktop_test_globs(folder)))
        self.assertEqual(listed('all', '2/2'), ('2/2', check._app_tests().desktop_glob()))
        lints = [part for part in ('1/2', '2/2') if any(c[1:] == ['run', 'lint'] for _, c in check.commands('desktop', False, 'node', 'npm', 'all', False, part))]
        self.assertEqual(lints, ['1/2'])

    def test_the_windows_job_runs_both_parts_of_a_two_part_matrix(self):
        text = (ROOT / '.github/workflows/tests-desktop-windows.yml').read_text()
        self.assertIn('part: [1, 2]', text)
        self.assertIn('PART: ${{ matrix.part }}/2', text)
        self.assertEqual(text.count('--part "$PART"'), 2)


if __name__ == '__main__':
    unittest.main()
