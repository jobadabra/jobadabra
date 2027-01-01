"""Guard: release — a Codex usage limit must not read as a failed review of the PR (the owner, web #952, 1 Jan 2027), nor hide a real verdict."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

TOOL = (Path(__file__).resolve().parents[3] / 'tools' / 'codex-label.mjs').as_posix()
BOT = {'login': 'chatgpt-codex-connector[bot]'}
HEAD = 'a' * 40
# The two answers as posted on web #952.
ASKED = 'Codex usage limits have been reached for code reviews. Please check with the admins of this repo to increase the limits by adding credits.'
AFTER = 'You have reached your Codex usage limits for code reviews.'


def summary(status, sha=HEAD, at='2027-01-01T12:29:36Z', **more):
    state = {'code_review': {'commit_sha': sha, 'status': status, **more}}
    return {'user': BOT, 'updated_at': at, 'body': f'<!-- codex-review-state:v1 {json.dumps(state)} -->'}


def notice(body, at):
    return {'user': BOT, 'created_at': at, 'body': body}


def label(comments, pushed='2027-01-01T12:00:00Z'):
    code = f"import('{TOOL}').then(m => console.log(m.wantedLabel({json.dumps(comments)}, '{HEAD}', '{pushed}')))"
    return subprocess.run(['node', '-e', code], capture_output=True, text=True, check=True, timeout=30).stdout.strip()


@unittest.skipUnless(shutil.which('node'), 'needs node')
class CodexLimitTest(unittest.TestCase):
    def test_a_limit_is_said_as_a_limit(self):
        ask = {'user': {'login': 'github-actions[bot]'}, 'created_at': '2027-01-01T12:20:00Z', 'body': f'@codex review <!-- codex-ask: {HEAD} -->'}
        self.assertEqual(label([ask, notice(ASKED, '2027-01-01T12:20:16Z')]), 'Codex: usage limit')
        self.assertEqual(label([summary('failed'), notice(AFTER, '2027-01-01T12:29:41Z')]), 'Codex: usage limit')
        self.assertEqual(label([notice(ASKED, '2027-01-01T12:20:16Z')]), 'Codex: usage limit')

    def test_a_notice_older_than_the_push_says_nothing_about_this_head(self):
        """Gitar on #5607."""
        self.assertEqual(label([notice(ASKED, '2027-01-01T11:00:00Z')]), 'Codex: not reviewed')
        self.assertEqual(label([notice(ASKED, '2027-01-01T12:25:00Z'), summary('failed')]), 'Codex: failed')

    def test_a_real_answer_wins_and_an_old_limit_says_nothing(self):
        done = summary('completed', has_any_findings=False, has_unresolved_findings=False)
        self.assertEqual(label([notice(ASKED, '2027-01-01T12:20:16Z'), done]), 'Codex: no findings')
        self.assertEqual(label([summary('failed')]), 'Codex: failed')
        self.assertEqual(label([notice(ASKED, '2027-01-01T09:00:00Z'), summary('failed')]), 'Codex: failed')
        self.assertEqual(label([summary('completed', sha='b' * 40, has_any_findings=False), notice(ASKED, '2027-01-01T12:40:00Z')]), 'Codex: not re-reviewed')


if __name__ == '__main__':
    unittest.main()
