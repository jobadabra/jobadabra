"""Guard: READY needs GitHub's own merge state "clean", not only the newest check row per name (web #459, 6 Nov 2026: a push and a body edit started two runs of the gate,
one cancelled the other; the watcher read the newest row (green) and Gitar approved, GitHub's merge state read BLOCKED beside the cancelled twin, the owner saw a red X).
Runs the real watcher against the fake gh of tests/fake_gh_rest.py (answers from files, no network)."""
import importlib.util
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.fake_gh_env import NO_GH_LOGS
from tests.ship_watch_guard import WATCH_HANG_GUARD_S

ROOT = Path(__file__).resolve().parents[3]
SHA = 'a' * 40


@unittest.skipUnless(shutil.which('jq') and shutil.which('bash'), 'needs jq and bash')
class ShipWatchReadyCleanTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, True)
        (self.tmp / 'bin').mkdir()
        gh = self.tmp / 'bin' / 'gh'
        gh.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{ROOT / "tests" / "fake_gh_rest.py"}" "$@"\n')
        gh.chmod(gh.stat().st_mode | stat.S_IEXEC)
        (self.tmp / 'fix.sh').write_text('#!/bin/sh\nexit 0\n')
        self.log, self.pidfile = self.tmp / 'ship.log', self.tmp / 'watch.pid'

    def watch(self, mergestates, twins='', labels='Gitar: approved', reviews=None, heads='', claude=None, variables=None, var_every='0', now='2027-01-01T00:00:00Z', main_says='held'):
        """One look per line of mergestates (the fewest that show the case: a look costs about 3 s of bash), then the PR closes. Every look: the gate green (newest row), no draft."""
        self.log.write_text('ship: opened\n')
        looks = len(mergestates)
        files = {'states': 'OPEN\n' * looks + 'CLOSED\n', 'drafts': 'false\n' * (looks + 1), 'labels': (labels + '\n') * (looks + 1), 'mergeables': '', 'fixes': '', 'checks': '', 'runs': 'gate\n' * (looks + 1),
                 'verdicts': '', 'heads': (heads + '\n') * 12 if heads else '', 'looks': '0', 'mergestates': '\n'.join(mergestates) + '\n', 'twins': twins}
        for name, text in files.items():
            (self.tmp / name).write_text(text)
        if reviews is not None:
            (self.tmp / 'reviews.json').write_text(json.dumps(reviews))
        if variables is not None:   # the variable per look (true | false | 404), after the PR read of that look
            (self.tmp / 'variables').write_text('\n'.join(variables) + '\n')
        if claude is not None:   # the repository variable CLAUDE_REVIEW_ENABLED (REST body); None = no such variable (404)
            (self.tmp / 'rest').mkdir(exist_ok=True)
            (self.tmp / 'rest' / 'repos_o_r_actions_variables_CLAUDE_REVIEW_ENABLED').write_text(json.dumps({'name': 'CLAUDE_REVIEW_ENABLED', 'value': claude}))
        env = {**os.environ, **NO_GH_LOGS, 'CODEX_THREAD_ID': '', 'CODEX_SESSION_ID': '', 'CMUX_SURFACE_ID': '', 'PATH': f'{self.tmp / "bin"}{os.pathsep}{os.environ["PATH"]}', 'FAKE_GH_DIR': str(self.tmp),
               'PR_REST_CACHE': str(self.tmp / 'cache'), 'SHIP_WATCH_POLL': '0', 'SHIP_WATCH_CAP': '60', 'SHIP_WATCH_FIX': str(self.tmp / 'fix.sh')}
        if var_every is not None:   # 0 = read the variable every look (the flip tests); None = the watcher's own default (every 600 s)
            env['SHIP_WATCH_VAR_EVERY'] = var_every
        env['SHIP_WATCH_NOW'] = now   # after CODEX_OUT_UNTIL by default: the lasting Codex rule
        env.pop('CODEX_OUT_UNTIL', None)
        (self.tmp / 'main-hold').write_text(f'#!/bin/sh\necho "{main_says}"\n'); (self.tmp / 'main-hold').chmod(0o755)
        env['SHIP_WATCH_MAIN_HOLD'] = str(self.tmp / 'main-hold')   # the newest main's rule (tools/draft-ready.mjs hold), never the real main in a test
        env.pop('SHIP_WATCH_DRAFT_OK', None)
        subprocess.run(['bash', str(ROOT / 'tools' / 'ship-watch.sh'), '7', str(self.log), str(self.pidfile), 'o/r'], env=env, timeout=WATCH_HANG_GUARD_S, check=True)
        return self.log.read_text().splitlines()[1:]

    def test_the_459_case_is_not_ready(self):
        """Green newest row, a cancelled twin beside it, merge state BLOCKED: GREEN may be said, READY never."""
        lines = self.watch(['blocked'], twins='cancelled')
        self.assertFalse(any('READY' in line for line in lines), lines)

    def test_ready_comes_when_the_merge_state_turns_clean_and_only_once(self):
        lines = self.watch(['blocked', 'clean', 'clean'])
        self.assertEqual([line for line in lines if 'READY' in line], ['ship: READY #7 new1'], lines)

    def test_with_claude_reviews_off_no_review_is_waited_for(self):
        """31 Dec 2026 (Gitar cancelled): the variable is missing or not "true", so green checks and a clean merge state are READY, whatever old labels the PR carries."""
        for claude in (None, 'false'):
            lines = self.watch(['clean'], labels='Gitar: reviewing', claude=claude)
            self.assertTrue(any('READY' in line for line in lines), (claude, lines))

    def test_an_unread_review_switch_never_makes_a_pr_ready_unreviewed(self):
        """A rate limit or an outage on the first read of CLAUDE_REVIEW_ENABLED counts as on."""
        lines = self.watch(['clean'], labels='', variables=['refused'])
        self.assertFalse(any('READY' in line for line in lines), lines)

    def test_a_pr_with_a_claude_label_is_ready_on_claude_approved_only(self):
        """13-14 Nov 2026 (cr 2a, owner: "replace Gitar with Claude Code review"): a PR carrying a "Claude: …" label is READY only on "Claude: approved" AND a newest review of ours that approves THIS head
        (a stale label, or #4115: "Gitar: approved" beside a Claude "Request changes" on one head, is never ready); "· not re-reviewed" is an older head."""
        def review(sha, verdict, at):
            return {'node_id': at, 'user': {'login': 'github-actions[bot]'}, 'state': 'COMMENTED', 'submitted_at': at, 'body': f'**Claude review: {verdict}**\n\n<!-- claude-review sha={sha} findings= -->'}
        ok, no = review(SHA, '✅ Approve', '2026-11-14T10:00:00Z'), review(SHA, '⛔ Request changes', '2026-11-14T11:00:00Z')
        ready = lambda labels, reviews: any('READY' in line for line in self.watch(['clean'], labels=labels, reviews=reviews, heads=SHA, claude='true'))
        self.assertTrue(ready('Claude: approved', [ok]))
        self.assertTrue(ready('Claude: approved,Gitar: reviewing', [ok]), 'Gitar\'s own state no longer matters on a Claude PR')
        filler = [{'node_id': f'f{n}', 'user': {'login': 'github-actions[bot]'}, 'state': 'COMMENTED', 'submitted_at': '2026-11-13T%02d:00:00Z' % (n % 24), 'body': 'x'} for n in range(100)]
        self.assertTrue(ready('Claude: approved', filler + [ok]), 'the newest review is on page 2 of the reviews (Gitar\'s finding on #4124)')
        self.assertFalse(ready('Claude: approved', [ok, no]), 'the newest review asks for changes')
        self.assertFalse(ready('Claude: approved', [dict(ok, body=ok['body'].replace(SHA, 'b' * 40))]), 'the label is stale: the newest review is of another head')
        self.assertFalse(ready('Claude: approved', []), 'no review of ours at all')
        app = lambda review, login: dict(review, node_id=login + review['node_id'], user={'login': login})
        self.assertTrue(ready('Claude: approved', [no, app(dict(ok, submitted_at='2026-11-14T12:00:00Z'), 'jobadabra-review[bot]')]), 'our app approves after an older review posted as Actions')
        self.assertFalse(ready('Claude: approved', [ok, app(no, 'jobadabra-review[bot]')]), 'our app asks for changes after an older approval')
        self.assertFalse(ready('Claude: approved', [app(ok, 'someone')]), 'a stranger who copies the marker')
        for labels in ('Claude: not reviewed,Gitar: approved', 'Claude: changes requested,Gitar: approved', 'Claude: reviewing,Gitar: approved', 'Claude: approved · not re-reviewed,Gitar: approved', 'Claude: approved,Working on PR comments'):
            self.assertFalse(ready(labels, [ok]), labels)

    def test_open_notes_are_not_ready_and_the_watcher_recounts_them(self):
        """15 Dec 2026 (owner: "Label shows open notes"): a resolved thread starts no workflow, and two repos have no tick, so the watcher itself asks for the recount while a green PR shows open notes; never for a plain approval."""
        ok = {'node_id': 'r1', 'user': {'login': 'github-actions[bot]'}, 'state': 'COMMENTED', 'submitted_at': '2026-12-15T10:00:00Z', 'body': f'**Claude review: ✅ Approve**\n\n<!-- claude-review sha={SHA} findings= -->'}
        asked = self.tmp / 'asked'
        (self.tmp / 'recount.sh').write_text(f'#!/bin/sh\necho "$GITHUB_REPOSITORY $CLAUDE_REVIEW_ENABLED $1" >> "{asked.as_posix()}"\n')
        with mock.patch.dict(os.environ, {'SHIP_WATCH_CLAUDE_LABEL': f'sh {(self.tmp / "recount.sh").as_posix()}'}):
            for label in ('Claude: 1 note to fix', 'Claude: 3 notes to fix', 'Claude: approved · 2 notes open'):   # the old name too, until every open PR is relabelled
                lines = self.watch(['clean'], labels=label + ',Gitar: approved', reviews=[ok], heads=SHA, claude='true')
                self.assertFalse(any('READY' in line for line in lines), (label, lines))
            self.assertEqual(asked.read_text().splitlines(), ['o/r true 7'] * 3)
            asked.unlink()
            self.assertTrue(any('READY' in line for line in self.watch(['clean'], labels='Claude: approved', reviews=[ok], heads=SHA, claude='true')))
            self.assertFalse(asked.exists())

    def test_an_approval_with_only_low_notes_left_is_ready(self):
        """Owner, 22 Dec 2026 ("Yes, collect them"): "Claude: approved · N small notes later" counts as approved, for this head's review only."""
        ok = {'node_id': 'r1', 'user': {'login': 'github-actions[bot]'}, 'state': 'COMMENTED', 'submitted_at': '2026-12-22T10:00:00Z', 'body': f'**Claude review: ✅ Approve**\n\n<!-- claude-review sha={SHA} findings= -->'}
        ready = lambda label, review: any('READY' in line for line in self.watch(['clean'], labels=label, reviews=[review], heads=SHA, claude='true'))
        self.assertTrue(ready('Claude: approved · 1 small note later', ok))
        self.assertTrue(ready('Claude: approved · 3 small notes later', ok))
        self.assertFalse(ready('Claude: approved · 1 small note later', dict(ok, body=ok['body'].replace(SHA, 'b' * 40))), 'the newest review is of another head')

    def codex(self, label, verdict=None, sha=SHA, login='chatgpt-codex-connector[bot]', before=0, then=None, now='2027-01-01T00:00:00Z', main_says='held'):
        """The watcher's lines for a PR that meets every other condition, with this Codex label and, after `before` other comments, Codex's own state comment: `verdict` (default: the label's) on `sha`.
        then: the verdicts of later looks. The marker is spaced and its keys reordered: only its meaning counts (tools/codex-label.mjs parses it too)."""
        flags = {'no findings': ('completed', False, False), 'resolved': ('completed', True, False), 'findings': ('completed', True, True)}
        def comment(said):
            status, found, unresolved = flags.get(said, (said, None, None))
            state = {'security_review': {'commit_sha': SHA}, 'code_review': {'status': status, 'has_any_findings': found, 'has_unresolved_findings': unresolved, 'commit_sha': sha}}
            return {'node_id': 'c1', 'user': {'login': login}, 'created_at': '2026-12-20T10:00:00Z', 'html_url': 'u', 'body': f'<!-- summary -->\n<!-- codex-review-state:v1 {json.dumps(state)} -->\n\nmore'}
        (self.tmp / 'rest').mkdir(exist_ok=True)
        other = [{'node_id': f'o{n}', 'user': {'login': 'github-actions[bot]'}, 'created_at': '2026-12-20T09:00:00Z', 'html_url': 'u', 'body': 'x'} for n in range(before)]
        said = [verdict or label, *(then or [])]
        for look, one in enumerate(said, 1):
            rows = other + [comment(one)]
            for page in range(1, len(rows) // 100 + 2):
                name = 'repos_o_r_issues_7_comments_per_page_100' + (f'_page_{page}' if page > 1 else '')
                (self.tmp / 'rest' / (name if look == 1 else f'{name}.look{look}')).write_text(json.dumps(rows[(page - 1) * 100:page * 100]))
        return self.watch(['clean'] * len(said), labels=f'Codex: {label},Gitar: approved', heads=SHA, now=now, main_says=main_says)

    def test_a_pr_with_a_codex_label_is_ready_only_with_no_finding_left_on_this_head(self):
        """20 Dec 2026 (owner: "all the PRs should have no findings from Claude or Codex. Everything should be fixed for the PR to be considered ready")."""
        ready = lambda *args, **more: any('READY' in line for line in self.codex(*args, **more))
        self.assertTrue(ready('no findings'))
        self.assertTrue(ready('resolved', before=100), 'the state comment is on page 2 of the comments')
        for label in ('findings', 'not re-reviewed'):   # the rule names the two good labels, so every other one holds
            self.assertFalse(ready(label, 'no findings'), label)
        self.assertFalse(ready('no findings', sha='b' * 40), 'the label lags a push: Codex reviewed an older head')
        self.assertFalse(ready('no findings', 'findings'), 'the label lags a second review of the same head')
        self.assertFalse(ready('no findings', login='someone'), 'a stranger who copies the marker')

    def test_until_codex_out_until_only_open_codex_findings_hold_a_pr(self):
        """Owner, 22 Dec 2026: "until 27 Dec 2026 READY needs only green checks and Claude" (Codex's limit used up); web #854 stayed a draft on CODEX FAILED. A finished review with open findings still holds."""
        out = '2026-12-24T10:00:00Z'
        ready = lambda *args, **more: any('READY' in line for line in self.codex(*args, now=out, **more))
        for label, said in (('failed', 'failed'), ('not reviewed', 'running'), ('not re-reviewed', 'no findings'), ('reviewing', 'running')):
            self.assertTrue(ready(label, said), label)
        self.assertFalse(any('CODEX FAILED' in line for line in self.codex('failed', 'failed', now=out)), 'nothing held, nothing to tell')
        self.assertFalse(ready('findings'), 'a finished review with open findings holds')
        self.assertFalse(ready('no findings', 'findings'), 'its state comment says open findings on this head: holds though the label lags')
        self.assertFalse(any('READY' in line for line in self.codex('failed', 'failed', now='2026-12-26T22:00:00Z')), 'from the end date on, the full rule again')

    def test_a_running_watcher_follows_the_newest_mains_rule(self):
        """Coordinator 27, 24 Dec 2026, after #5409 and phone #10 stayed drafts under watchers started before #5410: "the watcher asks the newest main for the verdict, not its own old copy"."""
        self.assertTrue(any('READY' in line for line in self.codex('findings', main_says='ready')), 'its own copy holds, main says ready: READY')
        self.assertFalse(any('READY' in line for line in self.codex('findings', main_says='Codex: Codex: findings')), 'main holds too')

    def test_a_failed_codex_review_is_told_once_a_failure_and_wakes_the_session(self):
        lines = self.codex('no findings', 'failed', then=['failed', 'running', 'failed'])
        self.assertFalse(any('READY' in line for line in lines), lines)
        lines = [line for line in lines if 'CODEX' in line]
        self.assertEqual(len(lines), 2, f'once per failure, again after a new review: {lines}')
        self.assertRegex(lines[0], r'^ship: CODEX FAILED #7 aaaaaaa \(.*the owner decides\)$')
        log = self.tmp / 'wait.log'
        log.write_text(lines[0] + '\n')
        said = subprocess.run(['sh', str(ROOT / 'tools' / 'ship-wait.sh'), str(log)], env={**os.environ, 'SHIP_WAIT_CAP': '0'}, capture_output=True, text=True, timeout=WATCH_HANG_GUARD_S, check=False)
        self.assertEqual(said.stdout.strip(), lines[0])
        for tool in ('claude-pr-events.py', 'codex-pr-events.py'):
            spec = importlib.util.spec_from_file_location(tool[:-3].replace('-', '_'), ROOT / 'tools' / tool)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            self.assertTrue(getattr(module, 'WAKE', getattr(module, 'EVENT', None)).match(lines[0]), tool)

    def test_with_the_reviewer_off_a_leftover_claude_label_never_holds_a_pr_back(self):
        """14 Nov 2026 (owner: "disable Claude for now"; coordinator mac-95): every new PR carried "Claude: not reviewed" and could never be READY. Off (no variable, or not "true") = no review is waited for;
        on = the Claude rule above."""
        for claude in (None, 'false', ''):
            lines = self.watch(['clean'], labels='Claude: not reviewed', heads=SHA, claude=claude)
            self.assertTrue(any('READY' in line for line in lines), (claude, lines))
        self.assertFalse(any('READY' in line for line in self.watch(['clean'], labels='Claude: not reviewed', heads=SHA, claude='true')), 'on: the Claude rule holds it')
        self.assertFalse(any('READY' in line for line in self.watch(['clean'], labels='Working on PR comments', heads=SHA)), 'off: a session still at work holds it')

    def test_a_deleted_variable_turns_a_running_watcher_off_at_once(self):
        """#4162: a watcher that read "true" and then finds the variable deleted (404) is off, not "keep the last answer" (that is for outages)."""
        labels = 'Claude: not reviewed'
        lines = self.watch(['clean', 'clean'], labels=labels, heads=SHA, variables=['true', '404'])
        self.assertEqual([line for line in lines if 'READY' in line], [f'ship: READY #7 {SHA[:7]}'], lines)
        lines = self.watch(['clean'], labels=labels, heads=SHA, variables=['true'])
        self.assertFalse(any('READY' in line for line in lines), 'on: the Claude rule holds it')

    def test_a_computing_merge_state_holds_ready_and_does_not_re_arm_it(self):
        lines = self.watch(['clean', 'unknown', 'clean'])
        self.assertEqual([line for line in lines if 'READY' in line], ['ship: READY #7 new1'], lines)

    def test_a_non_clean_state_that_is_not_blocking_checks_never_says_ready(self):
        for state in ('unstable', 'behind', 'dirty', 'draft'):
            self.assertFalse(any('READY' in line for line in self.watch([state])), state)

    def variable_reads(self):
        return [c for c in (self.tmp / 'calls').read_text().splitlines() if c.startswith('api') and c.endswith('/actions/variables/CLAUDE_REVIEW_ENABLED')]

    def test_the_variable_is_read_once_per_interval_not_once_per_look(self):
        """14 Nov 2026 (rb; gh-rest-report.sh: 214 spent calls an hour, a missing variable is a 404 and a 404 is charged every look): with the default interval three looks make one read;
        interval 0 reads it at every look, so a flip is still seen by the watcher that lives 48 h."""
        self.watch(['clean'] * 3, variables=['404'] * 3, var_every=None)
        self.assertEqual(len(self.variable_reads()), 1, self.variable_reads())
        (self.tmp / 'calls').unlink()
        self.watch(['clean'] * 3, variables=['404'] * 3, var_every='0')
        self.assertEqual(len(self.variable_reads()), 3, self.variable_reads())


if __name__ == '__main__':
    unittest.main()
