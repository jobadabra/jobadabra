"""Guard: release — every PR opens as a draft and only tools/ship-watch.sh makes it ready, so a PR that is not a draft is one the owner may merge
(owner, 24 Dec 2026, asked via coordinator 27: "New pull requests open as a draft and turn into normal ones only when everything is green and Claude has approved. So whatever isn't a draft is ready for you to merge"
→ "Yes, all three (Recommended)"). Without it a session's PR opens ready and the owner merges a red or unreviewed one. Runs ship.sh's option parsing only (no git, no network)."""
import os
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SHIP = ROOT / 'tools' / 'ship.sh'


def draft_after(*args, env_draft=None):
    """SHIP_PR_DRAFT as ship.sh leaves it after reading `args`: the option loop and the default line, run alone."""
    text = SHIP.read_text(encoding='utf-8')
    start, end = text.index('for arg in "$@"; do'), text.index('export SHIP_PR_DRAFT="${SHIP_PR_DRAFT-1}"')
    end = text.index('\n', end)
    script = 'args=(); flags=""\n' + text[start:end] + '\nprintf "[%s]" "${SHIP_PR_DRAFT-unset}"\n'
    env = {k: v for k, v in os.environ.items() if k != 'SHIP_PR_DRAFT'}
    if env_draft is not None:
        env['SHIP_PR_DRAFT'] = env_draft
    return subprocess.run(['bash', '-c', script, 'ship', *args], capture_output=True, text=True, env=env, timeout=30).stdout


class ShipDraftDefaultTest(unittest.TestCase):
    def test_a_pr_opens_as_a_draft_unless_ready_is_asked(self):
        self.assertEqual(draft_after(), '[1]', 'no option: a draft')
        self.assertEqual(draft_after('--background'), '[1]')
        self.assertEqual(draft_after('--draft'), '[1]')
        self.assertEqual(draft_after('--ready'), '[]', '--ready: a normal PR, for the one the owner asks for')

    def test_the_background_run_keeps_the_choice(self):
        self.assertEqual(draft_after(env_draft=''), '[]', 'the detached run of a --ready ship inherits the empty value')
        self.assertEqual(draft_after(env_draft='1'), '[1]')

    def test_opening_and_a_later_push_use_it(self):
        pr = (ROOT / 'tools' / 'ship-pr.sh').read_text(encoding='utf-8')
        self.assertIn('pr_open "$repo" "$branch" "$title" "$body" ${SHIP_PR_DRAFT:+draft}', pr, 'the PR opens as a draft')
        self.assertIn('if [ -n "${SHIP_PR_DRAFT:-}" ]; then gh pr ready "$n" --undo', pr, 'a new push makes it a draft again until READY')


if __name__ == '__main__':
    unittest.main()
