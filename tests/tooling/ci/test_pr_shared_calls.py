"""Guard: release — GitHub's short-term limit refuses every session at once and the PR watchers see no READY, RED or MERGED (31 Dec 2026: 10,500 calls in an hour).
Sources the real tools/pr-rest-lib.sh against a stub gh that records its calls: a run's fixed facts are read once for all sessions; one short-term refusal pauses
every reader, a spent hourly budget does not."""
import os
import shutil
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
RUN = '{"head_sha":"abc","event":"pull_request","head_branch":"b","path":".github/workflows/x.yml","status":"in_progress"}'


@unittest.skipUnless(shutil.which('jq') and shutil.which('bash'), 'needs jq and bash')
class PrSharedCallsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, True)
        (self.tmp / 'bin').mkdir()
        gh = self.tmp / 'bin' / 'gh'
        gh.write_text('#!/bin/sh\necho "$*" >> "$STUB/calls"\ncat "$STUB/answer"\n')
        gh.chmod(gh.stat().st_mode | stat.S_IEXEC)
        (self.tmp / 'calls').write_text('')

    def answer(self, status, body, header=''):
        (self.tmp / 'answer').write_text(f'HTTP/2.0 {status}\n{header}\n\n{body}\n')

    def run_as(self, session, call):
        """One session's shell: its own ETag cache, the shared folder."""
        env = {**os.environ, 'STUB': str(self.tmp), 'PATH': f'{self.tmp / "bin"}{os.pathsep}{os.environ["PATH"]}', 'PR_REST_CACHE': str(self.tmp / session),
               'PR_SHARED_CACHE': str(self.tmp / 'shared'), 'GH_REST_LOG': 'off', 'GH_GRAPHQL_LOG': 'off'}
        done = subprocess.run(['bash', '-c', f'. "{(ROOT / "tools" / "pr-rest-lib.sh").as_posix()}" && {call}'], env=env, capture_output=True, text=True, timeout=60)
        return done.returncode, done.stdout

    def calls(self):
        return len((self.tmp / 'calls').read_text().splitlines())

    def test_a_runs_facts_are_read_once_for_every_session_without_its_status(self):
        self.answer('200 OK', RUN)
        first, second = self.run_as('a', 'pr_run o/r 5'), self.run_as('b', 'pr_run o/r 5')
        self.assertEqual(first, second)
        self.assertEqual(first[1].strip(), '{"head_sha":"abc","event":"pull_request","head_branch":"b","path":".github/workflows/x.yml"}')
        self.assertEqual(self.calls(), 1)

    def test_a_short_term_refusal_pauses_every_session(self):
        for header, body in (('Retry-After: 30', '{}'), ('', '{"message":"You have exceeded a secondary rate limit."}'),
                             ('X-Ratelimit-Remaining: 3678', '{"message":"API rate limit exceeded for user ID 1."}')):
            shutil.rmtree(self.tmp / 'shared', ignore_errors=True)
            (self.tmp / 'calls').write_text('')
            self.answer('403 Forbidden', body, header)
            self.assertEqual(self.run_as('a', 'pr_get repos/o/r/pulls/1')[0], 1)
            code, out = self.run_as('b', 'pr_get repos/o/r/pulls/2; echo "$? $(pr_last_status repos/o/r/pulls/2)"')
            self.assertEqual(out.strip(), '1 403')
            self.assertEqual(self.calls(), 1, header or body)

    def test_a_spent_hourly_budget_or_a_plain_403_pauses_nobody(self):
        self.answer('403 Forbidden', '{"message":"API rate limit exceeded"}', 'X-Ratelimit-Remaining: 0')
        self.run_as('a', 'pr_get repos/o/r/pulls/1')
        self.run_as('b', 'pr_get repos/o/r/pulls/2')
        self.assertEqual(self.calls(), 2)


if __name__ == '__main__':
    unittest.main()
