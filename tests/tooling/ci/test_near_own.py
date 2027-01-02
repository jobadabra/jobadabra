"""Guard: release — the change's own tests run before the push without waiting in the line, also with NEAR_TESTS=0, and a failure there stops the push
(owner, 24 Dec 2026, asked via coordinator 27: "The tests that belong to a change always run on the Mac before the push, without waiting in the line" → "Yes, all three (Recommended)").
Without it a push waits up to 5 minutes and goes, and CI finds the red its author would have seen in a minute (#5392). Pure: tools/near_own.py and near-tests.py's wiring, no test run."""
import importlib.util
import io
import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'tools'))
import near_own  # noqa: E402


def load_near_tests():
    spec = importlib.util.spec_from_file_location('near_tests_own', ROOT / 'tools' / 'near-tests.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class NearOwnTest(unittest.TestCase):
    def test_the_change_s_own_quick_tests_are_picked_in_their_order(self):
        others = [('desktop', 'test/a.test.js'), ('python', 'tests/test_b.py'), ('desktop', 'test/c.test.js')]
        first = {'desktop/test/c.test.js', 'tests/test_b.py'}
        label = load_near_tests().label_of
        self.assertEqual(near_own.own_items(others, first, label), [('python', 'tests/test_b.py'), ('desktop', 'test/c.test.js')])

    def test_a_failure_before_the_line_stops_the_push_and_says_so(self):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            self.assertEqual(near_own.stop_early(['desktop/test/c.test.js'], [], ''), 1)
        self.assertIn('fix before the push (before any wait in the line)', err.getvalue())
        with redirect_stdout(out):
            self.assertEqual(near_own.stop_early([], [], ''), 0, 'NEAR_TESTS=0 with the own tests green: the push goes')

    def test_the_names_a_diff_defines_and_the_tests_that_mention_them(self):
        diff = '\n'.join(['+++ b/x.js', '+export function sendAnswer(item) {', "-const keyOf = (q) => q.trim();", '+def gave_up(a, b):', '+  sendAnswer(x);', '-let n = 3;',
                          '+++ b/tests/test_x.py', '+def helper_in_a_test(a):', '+    def test_something(self):'])
        self.assertEqual(near_own.changed_names(diff), ['gave_up', 'keyOf', 'sendAnswer'], 'a call, a plain value or a test file\'s own function is not a changed function')
        asked = []
        grep = lambda args: (asked.append(args), 'desktop/test/a.test.js\ntests/test_b.py\n' if args[1] == 'sendAnswer' else '\n'.join(f't/{n}.js' for n in range(11)))[1]
        self.assertEqual(near_own.mentioning(ROOT, ['sendAnswer'], ['tests/test_b.py'], grep), ['desktop/test/a.test.js'], 'one that ran is not listed')
        self.assertEqual(asked[0][:2], ['-e', 'sendAnswer'])
        self.assertEqual(near_own.mentioning(ROOT, ['show'], [], grep), [], 'a common word (11 files) counts for nothing')
        self.assertEqual(near_own.mentioning(ROOT, [], [], grep), [], 'no name: nothing')
        line = near_own.mention_line([f't/{n}.test.js' for n in range(25)])
        self.assertIn('25 tests mention a changed function but were not run', line)
        self.assertIn('… and 5 more', line)

    def test_ship_runs_the_change_s_own_tests_also_with_near_tests_off(self):
        ship = (ROOT / 'tools' / 'ship.sh').read_text(encoding='utf-8')
        self.assertIn('if [ "${NEAR_TESTS:-1}" = 0 ]; then step "running the change\'s own tests (NEAR_TESTS=0: the rest is left to CI)"; own=--own-only', ship)
        self.assertIn('python3 "$here/tools/near-tests.py" $own ||', ship)
        main = (ROOT / 'tools' / 'near-tests.py').read_text(encoding='utf-8')
        before, lock = main.index('before_line(rules, others, first'), main.index('near_queue.one_at_a_time(say')
        self.assertLess(before, lock, 'the own tests run before the line is joined')
        self.assertIn('if early_failed or args.own_only:', main)

    def test_at_the_job_s_limit_what_did_not_run_is_counted_not_failed_and_a_failure_stays(self):
        near = load_near_tests()

        def job(label, code, files=()):
            return {'label': label, 'folder': ROOT, 'argv': [sys.executable, '-c', code], 'weight': 1, 'files': list(files), 'required': True, 'area': 'check', 'name': label}
        now = near.time.monotonic()
        queue = [job('red', 'raise SystemExit(1)'), job('hangs', 'import time; time.sleep(30)'), job('batch', '', [('python', 'tests/a.py'), ('python', 'tests/b.py')])]
        with redirect_stdout(io.StringIO()):
            failed, left, undecided = near.run(queue, None, None, 'main', now + 60, now + 60, lambda text: None, {}, {}, 1, now + 1)
        self.assertEqual((failed, left, undecided), (['red'], ['tests/a.py', 'tests/b.py'], ['hangs']))


if __name__ == '__main__':
    unittest.main()
