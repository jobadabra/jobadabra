"""Guard: release — a missed gh answer pushes to main: tools/ship-pr.sh ship_mode read "no answer from gh" as "direct", and tools/ship.sh then ran the full suites on the Mac and pushed
HEAD to main (20 Dec 2026, #5007: main's ruleset refused it, nothing got in; bug D18). ship_mode now asks gh again and, with still no answer, stops; and ship_may_push_main, checked right before
every push to main, allows it only when the mode was chosen (SHIP_MODE=direct) or origin is not on GitHub. A stub gh (no network) answers nothing, or only on its Nth call."""
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


@unittest.skipUnless(shutil.which('bash') and shutil.which('git'), 'needs bash and git')
class ShipModeNoAnswerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, True)
        (self.tmp / 'bin').mkdir()
        self.repo = self.tmp / 'repo'
        subprocess.run(['git', 'init', '-q', str(self.repo)], check=True)
        self.origin('https://github.com/o/r.git')
        gh = self.tmp / 'bin' / 'gh'
        # Counts its calls; answers `o/r` from the call named in answer_on (none: never answers, as when GitHub or the network is down).
        gh.write_text('#!/bin/sh\nd="$(dirname "$0")"\nn=$(( $(cat "$d/calls" 2>/dev/null || echo 0) + 1 ))\necho $n > "$d/calls"\n'
                      '[ -f "$d/answer_on" ] && [ "$n" -ge "$(cat "$d/answer_on")" ] && echo o/r\nexit 0\n')
        gh.chmod(0o755)

    def origin(self, url):
        subprocess.run(['git', '-C', str(self.repo), 'remote', 'remove', 'origin'], capture_output=True)
        subprocess.run(['git', '-C', str(self.repo), 'remote', 'add', 'origin', url], check=True)

    def run_shell(self, code, **env):
        full = {**os.environ, 'PATH': f'{self.tmp / "bin"}{os.pathsep}{os.environ["PATH"]}', 'SHIP_MODE': '', 'SHIP_MODE_BACKOFF': '0', **env}
        return subprocess.run(['bash', '-c', f'cd "{self.repo}"; . "{ROOT / "tools" / "ship-pr.sh"}"; {code}'], env=full, capture_output=True, text=True, timeout=60)

    def calls(self):
        f = self.tmp / 'bin' / 'calls'
        return int(f.read_text()) if f.exists() else 0

    def test_no_answer_from_gh_stops_with_a_clear_line_never_direct(self):
        done = self.run_shell('mode="$(ship_mode)"; echo "code=$? mode=$mode"')
        self.assertIn('code=1', done.stdout, done.stderr)
        self.assertNotIn('mode=direct', done.stdout)
        self.assertGreaterEqual(self.calls(), 3, 'asked again before giving up')
        self.assertRegex(done.stderr, r'ship: FAILED .*GitHub did not answer.*nothing was pushed')

    def test_a_late_answer_is_still_pr(self):
        (self.tmp / 'bin' / 'answer_on').write_text('2')
        done = self.run_shell('ship_mode')
        self.assertEqual((done.returncode, done.stdout.strip()), (0, 'pr'), done.stderr)

    def test_direct_only_when_chosen_or_off_github(self):
        self.assertEqual(self.run_shell('ship_mode', SHIP_MODE='direct').stdout.strip(), 'direct')
        self.origin('git@example.org:o/r.git')
        self.assertEqual(self.run_shell('ship_mode').stdout.strip(), 'direct', 'an origin that is not on GitHub pushes as before')

    def test_the_second_check_before_a_push_to_main(self):
        self.assertNotEqual(self.run_shell('ship_may_push_main direct').returncode, 0, 'a GitHub origin never takes a push to main unless SHIP_MODE=direct')
        self.assertNotEqual(self.run_shell('ship_may_push_main ""').returncode, 0)
        self.assertEqual(self.run_shell('ship_may_push_main direct', SHIP_MODE='direct').returncode, 0)
        self.assertNotEqual(self.run_shell('ship_may_push_main pr', SHIP_MODE='direct').returncode, 0, 'only the mode read as direct')
        self.origin('git@example.org:o/r.git')
        self.assertEqual(self.run_shell('ship_may_push_main direct').returncode, 0)

    def test_ship_checks_both_before_it_pushes_to_main(self):
        ship = (ROOT / 'tools' / 'ship.sh').read_text()
        self.assertRegex(ship, r'mode="\$\(ship_mode\)" \|\| ')
        before_push = ship[:ship.index('git push origin HEAD:main')]
        self.assertIn('ship_may_push_main "$mode"', before_push[before_push.rindex('else'):], 'checked in the branch that pushes to main')


if __name__ == '__main__':
    unittest.main()
