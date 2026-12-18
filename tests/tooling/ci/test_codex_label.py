"""Check the Codex PR label against the connector's versioned summary on #4881."""
import json
from pathlib import Path
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[3]


class CodexLabel(unittest.TestCase):
    def test_only_the_connector_can_label_the_current_commit(self):
        def summary(status='running', sha='abc', login='chatgpt-codex-connector[bot]', **flags):
            state = json.dumps(dict(code_review=dict(status=status, commit_sha=sha, **flags)))
            return dict(user=dict(login=login), body=f'<!-- codex-review-state:v1 {state} -->')

        cases = [
            ([], 'not reviewed'),
            ([summary(login='someone')], 'not reviewed'),
            ([summary()], 'reviewing'),
            ([summary('completed', 'old', has_any_findings=False)], 'not re-reviewed'),
            ([summary('completed', has_any_findings=False)], 'no findings'),
            ([summary('completed', has_any_findings=True, has_unresolved_findings=True)], 'findings'),
            ([summary('completed', has_any_findings=True, has_unresolved_findings=False)], 'resolved'),
            ([summary('failed')], 'failed'),
            ([summary('unknown')], 'unknown'),
            ([summary('completed', has_any_findings=False), summary()], 'reviewing'),
        ]
        js = """import {wantedLabel} from './tools/codex-label.mjs';
        const cases = JSON.parse(process.argv[1]);
        console.log(JSON.stringify(cases.map(c => wantedLabel(c,'abc'))));"""
        actual = subprocess.check_output(['node', '--input-type=module', '-e', js,
                                          json.dumps([c for c, _ in cases])], cwd=ROOT)
        self.assertEqual(json.loads(actual), ['Codex: ' + name for _, name in cases])

    def test_summary_edits_reach_the_shared_label_job(self):
        caller = (ROOT / '.github/workflows/pr-labels.yml').read_text()
        shared = (ROOT / '.github/workflows/pr-labels-shared.yml').read_text()
        self.assertIn('issue_comment:\n    types: [created, edited]', caller)
        self.assertIn("github.event.comment.user.login == 'chatgpt-codex-connector[bot]'", shared)
        self.assertIn('node tools/codex-label.mjs "$PR"', shared)
