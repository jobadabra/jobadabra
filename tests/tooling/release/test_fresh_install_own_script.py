"""Guard: release — the daily fresh-install check is the verdict on the installer people download; without this it can go red on a check the release never had, or stay red unheard.
#4526 (8 Dec 2026): main's windows-smoke.mjs checked a door #4243 added after stable desktop-v0.9.29 was built, so the Windows job was red 24 days and no one was told."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TEXT = (ROOT / '.github/workflows/fresh-install-smoke.yml').read_text()


def job(key):
    return re.split(r'(?m)^  [a-z-]+:\n', TEXT.split(f'\n  {key}:\n', 1)[1], maxsplit=1)[0]


class FreshInstallUsesTheReleaseScript(unittest.TestCase):
    def test_each_install_job_checks_out_the_release_tag(self):
        for key in ('mac', 'windows'):
            with self.subTest(job=key):
                self.assertRegex(job(key), r'uses: actions/checkout@v\d+[^\n]*\n\s+with:\n\s+ref: \$\{\{ needs\.pick\.outputs\.tag \}\}')

    def test_a_red_run_sends_one_alert(self):
        alert = job('alert')
        for need in ('mac', 'windows', 'ai-setup'):
            self.assertIn(need, alert.split('needs:', 1)[1].split('\n', 1)[0])
        self.assertIn("failure() && (github.event_name != 'workflow_dispatch' || !startsWith(github.ref, 'refs/heads/') || github.ref == 'refs/heads/main')", alert)   # as harness-daily: only a branch dispatch is silent
        self.assertIn('node ci-alert.mjs failure', alert)


if __name__ == '__main__':
    unittest.main()
