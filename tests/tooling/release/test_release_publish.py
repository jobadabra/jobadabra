"""Guard: release — without it two build lanes publishing at once fail a good build, and the fallback ships the previous Windows installer under this version's stable name.
tools/release-publish.sh with a fake gh on PATH: no network."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SCRIPT = ROOT / 'tools' / 'release-publish.sh'
# The fake: every call is logged; `edit` fails EDIT_FAILS times; `view` answers the draft flag or the asset names, or fails when told to.
GH = r'''#!/usr/bin/env bash
echo "$*" >> "$LOG"
case "$1 $2" in
  "release edit") n=$(grep -c "^release edit" "$LOG"); [ "$n" -gt "${EDIT_FAILS:-0}" ] || { echo "release not found" >&2; exit 1; } ;;
  "release view") [ -z "${VIEW_FAILS:-}" ] || exit 1; case "$*" in *isDraft*) echo "${IS_DRAFT:-true}" ;; *) printf '%s\n' $ASSETS ;; esac ;;
  "release download") mkdir -p "${@: -1}"; for a in "$@"; do case $a in *.exe) echo "$3" > "${@: -1}/$a" ;; esac; done ;;
  "api "*) echo desktop-v0.9.0 ;;
esac
'''


class PublishTests(unittest.TestCase):
    def run_script(self, *args, **env):
        with tempfile.TemporaryDirectory() as folder:
            gh, log = Path(folder) / 'gh', Path(folder) / 'log'
            gh.write_text(GH, newline='\n')
            gh.chmod(0o755)
            log.write_text('')
            done = subprocess.run(['bash', str(SCRIPT), *args], cwd=folder, capture_output=True, text=True, env={
                **os.environ, 'PATH': f'{folder}{os.pathsep}{os.environ["PATH"]}', 'LOG': log.as_posix(), 'RELEASE_RETRY_SECONDS': '0', 'GITHUB_REPOSITORY': 'o/r', **env})
            return done, log.read_text().splitlines()

    def test_publishing_a_release_the_other_lane_just_published_is_done(self):
        done, calls = self.run_script('publish', 'desktop-v0.9.1', EDIT_FAILS='9', IS_DRAFT='false')
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(sum(c.startswith('release edit') for c in calls), 1)

    def test_a_short_miss_is_tried_again_and_a_lasting_one_fails_after_four(self):
        done, calls = self.run_script('publish', 'desktop-v0.9.1', EDIT_FAILS='2')
        self.assertEqual((done.returncode, sum(c.startswith('release edit') for c in calls)), (0, 3), done.stderr)
        done, calls = self.run_script('publish', 'desktop-v0.9.1', EDIT_FAILS='9')
        self.assertEqual((done.returncode, sum(c.startswith('release edit') for c in calls)), (1, 4))

    def uploads(self, **env):
        done, calls = self.run_script('carry-windows', '0.9.1', **env)
        self.assertEqual(done.returncode, 0, done.stderr)
        return [c for c in calls if c.startswith('release upload')]

    def test_the_stable_name_is_never_replaced_when_this_versions_installer_is_there(self):
        self.assertEqual(self.uploads(ASSETS='Jobadabra-0.9.1-x64.exe Jobadabra-windows-x64.exe'), [])
        only_own = self.uploads(ASSETS='Jobadabra-0.9.1-x64.exe')
        self.assertEqual(only_own, ['release upload desktop-v0.9.1 own/Jobadabra-windows-x64.exe'], 'a missing stable name gets this version, with no clobber')

    def test_a_release_that_cannot_be_read_is_left_alone(self):
        self.assertEqual(self.uploads(VIEW_FAILS='1'), [])

    def test_without_its_own_installer_the_previous_one_is_carried(self):
        self.assertEqual(self.uploads(ASSETS='Jobadabra-0.9.1-arm64.dmg'), ['release upload desktop-v0.9.1 previous/Jobadabra-windows-x64.exe --clobber'])

    def test_both_lanes_and_the_fallback_go_through_the_script(self):
        workflow = (ROOT / '.github/workflows/desktop.yml').read_text()
        self.assertEqual(workflow.count('release-publish.sh" publish'), 2)
        self.assertEqual(workflow.count('release-publish.sh" carry-windows'), 1)
        self.assertNotIn('--draft=false --prerelease', workflow)


if __name__ == '__main__':
    unittest.main()
