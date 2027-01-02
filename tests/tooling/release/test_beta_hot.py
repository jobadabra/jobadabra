"""Guard: release — without it a hot beta (tools/beta-release.sh --hot: no test of its own) could be built from an untested commit, or become the stable build everybody gets.

Owner, 21 Dec 2026: "why not assuming the master commit tests as being the truth? … I'd like a hot path for beta to just release. To have it in max 5 mins a new release".
The real scripts run with a fake `gh`; no network, no release touched.
"""
import os
import re
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'tools'))
import beta_pick  # noqa: E402
import canary_beta_kept  # noqa: E402
import e2e_gate  # noqa: E402

SHA = '7e07642' + 'a' * 33
HOT_MAC = 'Beta-approved: hot: tested on main at 7e07642, not again on the built app (2026-12-21)'
HOT_WIN = 'Beta-approved (Windows): hot: tested on main at 7e07642, not again on the built app (2026-12-21)'
FULL_MAC = 'Beta-approved: unit suites and every end-to-end suite passed on commit 7e07642 (2026-12-21)'
FULL_WIN = 'Beta-approved (Windows): unit suites and every Windows end-to-end suite passed on commit 7e07642 (2026-12-21)'
WORKFLOW = (ROOT / '.github' / 'workflows' / 'desktop.yml').read_text()


def job(name):
    """One job of desktop.yml: from its key to the next job's key."""
    return re.split(r'\n  [\w-]+:\n', WORKFLOW.split(f'\n  {name}:\n')[1])[0]


def fake(folder, name, body):
    """An executable stand-in called `name` in `folder`."""
    path = Path(folder) / name
    path.write_text('#!/usr/bin/env bash\n' + body)
    path.chmod(path.stat().st_mode | stat.S_IEXEC)


class NeverStable(unittest.TestCase):
    def test_no_reader_that_promotes_accepts_a_hot_line(self):
        for notes in (f'{HOT_MAC}\n{HOT_WIN}', f'{FULL_MAC}\n{HOT_WIN}', f'{HOT_MAC}\n{FULL_WIN}', f'{FULL_MAC}\n{FULL_WIN}\n{HOT_MAC}'):
            self.assertTrue(e2e_gate.is_hot(notes))
            self.assertEqual(e2e_gate.beta_verdict(notes, SHA), 'none')
            self.assertEqual(canary_beta_kept.approved_tags([{'tag_name': 'a', 'body': notes}]), set(), 'the soak promotes by itself')
        full = f'{FULL_MAC}\n{FULL_WIN}'
        self.assertFalse(e2e_gate.is_hot(full))
        self.assertEqual(e2e_gate.beta_verdict(full, SHA), 'green')
        self.assertEqual(canary_beta_kept.approved_tags([{'tag_name': 'a', 'body': full}]), {'a'})

    def test_release_stable_refuses_a_hot_beta_whatever_switch_is_set(self):
        for notes, code in ((f'{HOT_MAC}\n{HOT_WIN}', 0), ('', 1)):   # hot notes, and notes GitHub would not give
            for switch in ('SKIP_E2E', 'E2E_ALREADY_GREEN', 'E2E_NO_START', 'FRESH_E2E', 'NONE'):
                with self.subTest(switch=switch, code=code), tempfile.TemporaryDirectory() as folder:
                    fake(folder, 'gh', 'echo "$*" >> "$GH_LOG"\ncase "$*" in *isPrerelease*) echo true;; *assets*) printf "Jobadabra-0.9.90-x64.exe\\t7\\nJobadabra-windows-x64.exe\\t7\\n";; *"--json body"*) printf "%s\\n" "$NOTES"; exit "$CODE";; api*) echo ' + SHA + ';; esac\n')
                    log = Path(folder) / 'log'
                    env = {**os.environ, 'PATH': f'{folder}{os.pathsep}{os.environ["PATH"]}', 'GH_LOG': str(log), 'NOTES': notes, 'CODE': str(code), 'GITHUB_ACTIONS': 'true', switch: '1'}
                    done = subprocess.run(['bash', str(ROOT / 'tools' / 'release-stable.sh'), 'desktop-v0.9.90'], env=env, capture_output=True, text=True, timeout=30)
                    self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
                    self.assertIn('hot beta' if code == 0 else 'could not be read', done.stderr)
                    self.assertNotIn('release edit', log.read_text())

    def test_the_newest_fully_tested_beta_is_kept_behind_newer_hot_ones(self):
        def api(tag, day, body):
            return {'tag_name': tag, 'created_at': f'2026-12-{day}T03:00:00Z', 'published_at': f'2026-12-{day}T03:10:00Z', 'prerelease': True, 'draft': False, 'body': body}
        hot, full = f'{HOT_MAC}\n{HOT_WIN}', f'{FULL_MAC}\n{FULL_WIN}'
        kept = canary_beta_kept.beta_kept([api('hot2', 21, hot), api('hot1', 20, hot), api('full2', 19, full), api('full1', 18, full)])
        self.assertEqual(kept, {'hot2', 'full2'})


class ApprovalLine(unittest.TestCase):
    def approve(self, body, *args):
        """beta-approve.sh's new notes for a release whose notes are `body`, or None when it changed nothing."""
        with tempfile.TemporaryDirectory() as folder:
            tools = Path(folder) / 'tools'
            tools.mkdir()
            for name in ('beta-approve.sh', 'repos.sh'):
                (tools / name).write_text((ROOT / 'tools' / name).read_text())
            (tools / 'sync_release_labels.py').write_text('')
            fake(folder, 'gh', 'case "$1 $2" in "release view") printf "%s\\n" "$BODY";; "release edit") printf "%s" "${@: -1}" > "$OUT";; api*) echo 7e07642;; esac\n')
            out = Path(folder) / 'out'
            env = {**os.environ, 'PATH': f'{folder}{os.pathsep}{os.environ["PATH"]}', 'BODY': body, 'OUT': str(out), 'RED_ON_MAIN_NOTE': '', 'PASSED_ON_RETRY_FILE': ''}
            subprocess.run(['bash', str(tools / 'beta-approve.sh'), *args, 'desktop-v0.9.90'], env=env, check=True, capture_output=True, text=True, timeout=30)
            return out.read_text() if out.exists() else None

    def test_the_app_offers_a_hot_beta_on_its_own_platform_only(self):
        offered = {'mac': re.compile(r'^Beta-approved:', re.M), 'windows': re.compile(r'^Beta-approved \(Windows\):', re.M)}   # desktop/lib/updater.js
        for platform, args in (('mac', ['--hot']), ('windows', ['--hot', '--windows'])):
            notes = self.approve('Built from 7e07642', *args)
            self.assertRegex(notes, r'hot: tested on main at 7e07642, not again on the built app')
            self.assertEqual({name for name, mark in offered.items() if mark.search(notes)}, {platform})
            self.assertTrue(e2e_gate.is_hot(notes))

    def test_the_full_gate_replaces_the_hot_line_and_a_hot_run_never_replaces_the_full_one(self):
        notes = self.approve(HOT_MAC)   # the hot line alone in the notes: removing it leaves nothing
        self.assertFalse(e2e_gate.is_hot(notes))
        self.assertIn('every end-to-end suite passed on commit 7e07642', notes)
        self.assertIn(HOT_WIN, self.approve(f'{HOT_MAC}\n{HOT_WIN}'), "the other platform's line is its own gate's to replace")
        self.assertIsNone(self.approve(FULL_MAC, '--hot'))


class FullGateWithTheSoakOff(unittest.TestCase):
    def release(self, notes):
        """Run beta-approve.yml's own last step (Mac, soak off) on these notes -> the tools it called, in order."""
        step = (ROOT / '.github' / 'workflows' / 'beta-approve.yml').read_text().split('- name: Release it to this platform')[1]
        script = ''.join(line[10:] + '\n' for line in step.split('        run: |\n')[1].splitlines())
        with tempfile.TemporaryDirectory() as folder:
            tools = Path(folder) / 'tools'
            tools.mkdir()
            (tools / 'e2e_gate.py').write_text(f'import runpy, sys\nsys.path.insert(0, {str(ROOT / "tools")!r})\nrunpy.run_path({str(ROOT / "tools" / "e2e_gate.py")!r}, run_name="__main__")\n')
            fake(tools, 'beta-approve.sh', 'echo approve >> "$LOG"\ngrep -v "^Beta-approved: hot:" "$NOTES" > "$NOTES.new"; mv "$NOTES.new" "$NOTES"\n')
            fake(tools, 'release-stable.sh', 'echo stable >> "$LOG"\n')
            fake(folder, 'gh', 'cat "$NOTES"\n')
            body, log = Path(folder) / 'notes', Path(folder) / 'log'
            body.write_text(notes + '\n')
            env = {**os.environ, 'PATH': f'{folder}{os.pathsep}{os.environ["PATH"]}', 'NOTES': str(body), 'LOG': str(log), 'TAG': 'desktop-v0.9.90', 'PLATFORM': 'mac', 'SOAK': '', 'GITHUB_REPOSITORY': 'o/r'}
            subprocess.run(['bash', '-eo', 'pipefail', '-c', script], cwd=folder, env=env, check=True, capture_output=True, text=True, timeout=30)
            return log.read_text().split()

    def test_the_hot_line_is_replaced_before_a_promotion_and_a_hot_windows_line_waits(self):
        self.assertEqual(self.release(f'{HOT_MAC}\n{FULL_WIN}'), ['approve', 'stable'])
        self.assertEqual(self.release(f'{HOT_MAC}\n{HOT_WIN}'), ['approve'], 'Windows is not tested yet')
        self.assertEqual(self.release('notes'), ['stable'], 'a normal release goes straight to stable, as before')


class OnlyATestedCommit(unittest.TestCase):
    def test_journeys_must_be_finished_and_green_for_the_commit_and_finished_for_the_ones_before_it(self):
        def why(runs, before=()):   # (merge the run was started for, commit it tested when that differs, status, conclusion)
            full = [(merge, tested or (SHA if SHA.startswith(merge) else merge), status, conclusion) for merge, tested, status, conclusion in runs]
            return beta_pick.journey_problem(full, SHA, lambda other: other in before)
        self.assertEqual(why([]), '', 'its files reach no journey')
        self.assertEqual(why([('7e07642', None, 'completed', 'success'), (SHA, None, 'completed', 'success')]), '')
        for status, conclusion in (('in_progress', ''), ('queued', ''), ('completed', 'failure'), ('completed', 'cancelled'), ('completed', '')):
            self.assertNotEqual(why([('7e07642', None, status, conclusion)]), '', (status, conclusion))
        self.assertIn('ran on the later 3333333', why([('7e07642', '3333333' + 'b' * 33, 'completed', 'success')]), 'main moved before the run started: it tested other code')
        self.assertIn('ended failure', why([('1111111', SHA, 'completed', 'failure')]), 'a red run of this very code, started for an earlier merge')
        self.assertIn('earlier 1111111', why([('1111111', None, 'in_progress', '')], ['1111111']), 'the commit holds that untested change too')
        self.assertEqual(why([('2222222', None, 'in_progress', '')]), '', 'a newer commit still being tested says nothing about this one')
        self.assertEqual(why([('1111111', None, 'completed', 'cancelled')], ['1111111']), '')

    def run_script(self, *args, picker='sys.exit(1)', gate='exit 0'):
        with tempfile.TemporaryDirectory() as folder:
            tools = Path(folder) / 'tools'
            tools.mkdir()
            for name in ('beta-release.sh', 'repos.sh'):
                (tools / name).write_text((ROOT / 'tools' / name).read_text())
            (tools / 'red-main-gate.sh').write_text(f'{gate}\n')
            (tools / 'beta_pick.py').write_text(f'import sys\nassert "--hot" in sys.argv\n{picker}\n')
            fake(folder, 'gh', 'echo "gh $*" >> "$LOG"\ncase "$*" in *createdAt*) ;; "run list"*select*title*) ;; "run list"*) echo "42 https://example.test/42";; esac\n')
            fake(folder, 'git', 'echo "git $*" >> "$LOG"\n')
            fake(folder, 'sleep', '')
            log = Path(folder) / 'log'
            env = {**os.environ, 'PATH': f'{folder}{os.pathsep}{os.environ["PATH"]}', 'LOG': str(log)}
            done = subprocess.run(['bash', str(tools / 'beta-release.sh'), '--hot', '--no-watch', *args], env=env, capture_output=True, text=True, timeout=30)
            return done, log.read_text() if log.exists() else ''

    def test_no_tested_commit_starts_nothing(self):
        done, log = self.run_script()
        self.assertEqual(done.returncode, 1)
        self.assertIn('Nothing started', done.stdout)
        self.assertNotIn('workflow run', log)

    def test_head_is_refused_and_a_red_main_still_stops_it(self):
        for args, more in ((['--head'], {}), ([], {'picker': f'print("{SHA} 0")', 'gate': 'exit 1'})):
            done, log = self.run_script(*args, **more)
            self.assertNotEqual(done.returncode, 0)
            self.assertNotIn('workflow run', log)

    def test_it_runs_from_a_tag_at_the_tested_commit_even_when_that_is_mains_head(self):
        done, log = self.run_script(picker=f'print("{SHA} 0")')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn(f'git push -q -f origin {SHA}:refs/tags/beta-pick-7e07642', log)
        self.assertIn('--ref beta-pick-7e07642 -f beta=true -f hot=true', log)


class TheRun(unittest.TestCase):
    def test_the_commit_is_checked_again_before_anything_is_made(self):
        changes = job('changes')
        check = changes.index('python3 tools/beta_pick.py "$GITHUB_REPOSITORY" --hot --commit "$GITHUB_SHA"')
        self.assertLess(check, changes.index('id: version'))
        self.assertLess(check, changes.index('id: release'))
        self.assertIn('[ "$BETA" != true ] || [ "$NIGHTLY" = true ]', changes, 'the nightly keeps its full tests')
        self.assertEqual(changes.count("(inputs.nightly || inputs.beta) && !inputs.hot"), 2, 'no test plan, so no test job')
        self.assertEqual(changes.count('if [ "$HOT" = true ]; then echo "::error::'), 2, "a refused hot run never hands over to main's untested head")

    def test_each_platform_is_offered_by_its_own_build_alone(self):
        for name, build, flags in (('hot-mac', 'build', '--hot'), ('hot-windows', 'windows', '--hot --windows')):
            lane = job(name)
            self.assertIn(f'needs: [changes, {build}]', lane)
            self.assertIn(f"if: needs.changes.outputs.hot == 'true' && needs.{build}.result == 'success'", lane)
            self.assertIn(f'tools/beta-approve.sh {flags} "$TAG"', lane)
            self.assertIn('group: release-promote', lane)
            self.assertNotIn('release-stable.sh', lane)
            self.assertLess(lane.index('release-checks.sh --after-ci'), lane.index('beta-approve.sh'))
        for name in ('test-mac', 'test-windows', 'release-mac', 'release-windows'):
            self.assertIn("needs.changes.outputs.gate == 'true'", job(name).split('steps:')[0], f'{name} does not run in a hot beta')
        self.assertIn("if: needs.changes.outputs.gate == 'true' &&", job('main-ci').split('- name: Is a red already known?')[1], 'a hot beta reads no verdict')

    def test_the_built_app_is_still_signed_and_started_once_and_no_unit_test_runs(self):
        for name in ('build', 'windows'):
            text = job(name)
            smoke = text.split('Smoke test ·')[1].split('- name:')[0]
            self.assertIn("needs.changes.outputs.hot == 'true'", smoke)
            self.assertNotIn('continue-on-error', smoke)
            self.assertIn("if: needs.changes.outputs.gate != 'true' && needs.changes.outputs.hot != 'true'", text)

    def test_a_hot_beta_never_counts_as_the_last_tested_release(self):
        query = re.search(r"--jq '(.*?)' \|\| true\)", job('changes')).group(1)
        self.assertIn('hot:', query, 'the nightly still builds and tests that commit')
        self.assertNotIn('(?', query, "gh's own jq (Go regexp) refuses lookarounds; standalone jq accepts them, so only this line catches it")
        self.assertIn('/^Beta-approved:(?! hot:)/m', (ROOT / 'desktop/e2e/plan-run.mjs').read_text())


if __name__ == '__main__':
    unittest.main()
