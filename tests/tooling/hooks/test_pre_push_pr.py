"""tools/pre-push-check.sh for a pull-request push (12 Oct 2026): `SHIP_PR=1` (tools/ship.sh) and CI's `CI_GATES=1` run only the fast pure checks: no suite, no gate, no clean checkout. Fixture: pre_push_fixture.py."""
import time
import unittest

from tests.pre_push_fixture import PrePushFixture


class PrePushPrTest(PrePushFixture):
    def test_a_pr_push_runs_no_suite_and_takes_seconds(self):
        self.needed_committed()
        started = time.time()
        self.assertEqual(self.hook('PUSH_FULL=1 SHIP_PR=1 git push origin topic'), (0, ''))
        self.assertFalse(self.log.exists(), 'no suite started')
        self.assertLess(time.time() - started, 10)

    def test_a_plain_push_to_a_branch_is_a_pr_push(self):
        # Why (22 Dec 2026, the owner waited 10 min with no output): a plain push to a branch ran every suite here (463 s) although CI runs them on the PR.
        self.needed_committed()
        for push in ('git push origin HEAD:topic', 'git push origin topic', 'git push -u origin HEAD:refs/heads/topic'):
            with self.subTest(push=push):
                started = time.time()
                self.assertEqual(self.hook(push), (0, ''))
                self.assertFalse(self.log.exists(), 'no suite started')
                self.assertLess(time.time() - started, 10)

    def test_a_push_to_main_or_an_unread_target_keeps_every_suite(self):
        self.needed_committed()
        for push in ('git push origin HEAD:main', 'git push origin topic main', 'git push --all origin'):
            with self.subTest(push=push):
                self.hook(push)
                self.assertTrue(self.log.exists(), f'{push}: the suites ran')
                self.log.unlink()

    def test_a_pr_push_still_stops_a_long_subject(self):
        self.needed_committed()
        self.commit('y' * 80)
        code, err = self.hook('SHIP_PR=1 git push origin topic')
        self.assertEqual(code, 2)
        self.assertIn('over 72 characters', err)

    def test_a_pr_push_reports_both_a_long_subject_and_a_fix_without_a_test(self):
        self.needed_committed()
        self.commit('y' * 80 + '\n\nFixes #12')
        code, err = self.hook('SHIP_PR=1 git push origin topic')
        self.assertEqual(code, 2, err)
        self.assertIn('1) commit subject over 72 characters', err)
        self.assertIn('2) a commit fixes an issue but changes no test', err)
        self.assertIn('Push blocked by 2 check(s)', err)
        self.assertFalse(self.log.exists(), 'refused before any suite starts')

    def test_ci_gates_runs_the_same_checks(self):
        self.needed_committed()
        self.commit('y' * 80)
        self.assertEqual(self.hook('CI_GATES=1 git push origin topic')[0], 2)

    def test_architecture_output_appears_once_for_failures_and_advisories(self):
        self.needed_committed()
        for status, message in ((1, 'JS architecture: boundary refusal'), (0, 'JS architecture: advisory')):
            with self.subTest(status=status):
                self.commit('Set architecture verdict', {'tools/arch-check.py': f"import sys\nprint({message!r})\nsys.exit({status})\n"})
                code, err = self.hook('CI_GATES=1 git push origin topic')
                self.assertEqual(code, 2 if status else 0, err)
                self.assertEqual(err.count(message), 1, err)
                if status:
                    self.assertIn(f'1) {message}', err)
                else:
                    self.assertNotIn('Push blocked', err)

    def test_the_architecture_check_is_left_to_the_pr_on_a_ship_push_only(self):
        # Why (1 Nov 2026, owner "Yes, delete Group 1"): 6 stops in 1,403 local runs and 12,394 s; a ship push (SHIP_PR=1) leaves it to the PR's Fast checks (CI_GATES=1).
        self.needed_committed()
        self.commit('Architecture refuses', {'tools/arch-check.py': "import sys\nprint('architecture refusal')\nsys.exit(1)\n"})
        for push, blocked in (('SHIP_PR=1 git push origin topic', False), ('CI_GATES=1 git push origin topic', True), ('git push origin HEAD:main', True)):
            with self.subTest(push=push):
                code, err = self.hook(push)
                self.assertEqual(code, 2 if blocked else 0, err)
                self.assertEqual('architecture refusal' in err, blocked, err)

    def test_the_quick_file_checks_also_stop_a_ship_push(self):
        # Why (24 Dec 2026, coordinator 27 for the owner, who asks why PRs go red): the ship push left these to the PR's Fast checks, so #5368 went red on one raw
        # 16 px the push could have refused. Each takes about 1 s or less on CI and reads only files; the slower architecture check stays on the PR (test above).
        self.needed_committed()
        for name, path, body in (('lane registry', 'tools/lanes-check.mjs', "console.log('lane registry refusal');\nprocess.exit(1);\n"),
                                 ('design spacing', 'tools/spacing-scale.mjs', "console.log('design spacing refusal');\nprocess.exit(1);\n")):
            self.commit(f'{name} refuses', {path: body})
            for push in ('SHIP_PR=1 git push origin topic', 'CI_GATES=1 git push origin topic', 'git push origin HEAD:main'):
                with self.subTest(check=name, push=push):
                    code, err = self.hook(push)
                    self.assertEqual(code, 2, err)
                    self.assertIn(f'{name} refusal', err)
            self.commit(f'{name} passes', {path: "process.exit(0);\n"})

    def test_the_same_push_without_the_marker_still_runs_the_suites(self):
        self.needed_committed()
        self.assertEqual(self.hook('git push origin HEAD:main')[0], 0)
        self.assertTrue(self.log.exists())


if __name__ == '__main__':
    unittest.main()
