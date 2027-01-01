"""Guard: money — the Claude PR reviewer spends the owner's Claude plan, so one head is reviewed once, a day has a cap, and only the owner, a member or a dispatcher can ask for a review by hand; without
this a green-status loop or a stranger's "@claude review" drains the plan (owner, 13 Nov 2026: "Trial Claude on jobadabra", then "replace Gitar with Claude Code review"). Also pins what the posted review says
(APPROVE only with no high/medium finding, the full head sha in its marker, at most 5 findings) because READY and the label read it. Runs tools/claude-review.mjs under node; no network."""
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TOOL = (ROOT / 'tools' / 'claude-review.mjs').as_posix()
HEAD = 'a' * 40
PR = "{state:'OPEN', isDraft:false, title:'A change', head:'%s', headRepo:'o/r', status:'SUCCESS'}" % HEAD


def node(expr):
    code = f"import('{TOOL}').then(m => console.log(JSON.stringify({expr})))"
    return json.loads(subprocess.run(['node', '-e', code], capture_output=True, text=True, check=True, timeout=30).stdout.strip().splitlines()[-1])


def go(pr=PR, **kw):
    """decide() for the PR object `pr` with the keyword arguments `kw` given as a JS object body; -> its {go, reason}."""
    extra = ', '.join(f'{k}: {v}' for k, v in kw.items())
    return node(f"m.decide({{pr: {pr}, repo: 'o/r'{', ' + extra if extra else ''}}})")


@unittest.skipUnless(shutil.which('node'), 'needs node')
class ClaudeReviewTest(unittest.TestCase):
    def test_a_green_head_is_reviewed_once_and_the_cap_stops_the_plan_draining(self):
        self.assertEqual(go()['go'], True)
        self.assertEqual(go(reviews=f"[{{sha: '{HEAD}'}}]")['reason'], 'this head is already reviewed')
        self.assertEqual(go(today='60', cap='60')['reason'], 'cap')
        self.assertEqual(go(manual='true', today='60', cap='60')['go'], False, 'the owner\'s ask is under the cap too')
        self.assertEqual(go(PR.replace("status:'SUCCESS'", "status:'PENDING'"))['go'], True, 'a head is reviewed in parallel with CI: its checks do not matter (owner, 14 Nov 2026: "On every push, in parallel with CI")')
        self.assertEqual(go(wantedSha="'" + 'b' * 40 + "'")['reason'], 'the head moved since this was started')

    def test_a_fork_and_a_closed_pr_never_meet_the_token_even_when_asked(self):
        for manual in ('false', 'true'):
            self.assertEqual(go(PR.replace("headRepo:'o/r'", "headRepo:'x/r'"), manual=manual)['go'], False, 'a fork')
            self.assertEqual(go(PR.replace("'OPEN'", "'MERGED'"), manual=manual)['go'], False, 'a closed PR')

    def test_an_ask_by_hand_runs_on_a_draft_or_held_pr_a_green_head_does_not(self):
        held = PR.replace('isDraft:false', 'isDraft:true').replace("'A change'", "'DONT MERGE a change'")
        self.assertEqual(go(held)['go'], False)
        self.assertEqual(go(held, manual='true')['go'], True)

    def test_a_draft_is_reviewed_on_its_push_the_ai_fixers_draft_is_not(self):
        """Owner, 24 Dec 2026 ("New pull requests open as a draft and turn into normal ones only when everything is green and Claude has approved"): the approval makes a draft ready."""
        draft = PR.replace('isDraft:false', 'isDraft:true')
        self.assertEqual(go(draft)['go'], True, 'a draft of a session')
        self.assertEqual(go(draft.replace("isDraft:true", "isDraft:true, headRef:'fixer/feedback-abc'"))['go'], False, "the AI fixer's draft")

    def test_only_the_owner_a_member_or_a_dispatcher_can_ask(self):
        for asked_by in ('', 'NONE', 'CONTRIBUTOR', 'READ'):
            env = {**os.environ, 'MODE': 'manual', 'ASKED_BY': asked_by, 'PR': '7', 'GITHUB_REPOSITORY': 'o/r'}
            said = subprocess.run(['node', TOOL, 'gate'], capture_output=True, text=True, env=env, timeout=30).stdout
            self.assertIn('claude-review: go=false', said, asked_by)

    def test_the_review_says_approve_only_without_a_high_or_medium_finding(self):
        low, medium = {'severity': 'low', 'path': 'a.py', 'line': 3, 'title': 't', 'body': 'b'}, {'severity': 'medium', 'path': 'a.py', 'line': 4, 'title': 'u', 'body': 'b'}
        self.assertEqual(node(f"m.reviewPayload({{summary: 's', findings: [{json.dumps(low)}]}}, '{HEAD}').event"), 'APPROVE')
        self.assertEqual(node(f"m.reviewPayload({{summary: 's', findings: [{json.dumps(low)}, {json.dumps(medium)}]}}, '{HEAD}').event"), 'REQUEST_CHANGES')
        body = node(f"m.reviewPayload({{summary: 's', findings: []}}, '{HEAD}').body")
        self.assertIn(f'<!-- claude-review sha={HEAD} ', body)
        self.assertIn('✅ Approve', body)
        self.assertNotIn('Before the merge', body)
        self.assertIn('The small finding above does not hold the merge', node(f"m.reviewPayload({{summary: 's', findings: [{json.dumps(low)}]}}, '{HEAD}').body"), 'a low finding is approved, never forgotten')
        many = [dict(low, line=n) for n in range(1, 9)]
        self.assertEqual(node(f"m.reviewPayload({{summary: 's', findings: {json.dumps(many)}}}, '{HEAD}').comments.length"), 5)

    def test_an_approve_the_repository_refuses_is_posted_as_a_comment_then_without_inline_lines(self):
        calls = node("(() => { const seen = []; m.submitReview({event: 'APPROVE', comments: [{path: 'a', line: 1}]}, p => { seen.push([p.event, p.comments.length]); if (seen.length < 4) throw new Error('refused'); }); return seen; })()")
        self.assertEqual(calls, [['APPROVE', 1], ['APPROVE', 0], ['COMMENT', 1], ['COMMENT', 0]], 'an approval is tried without its inline lines before it becomes a comment (D19)')

    def test_a_note_on_a_file_outside_the_diff_leaves_the_approval_a_real_approve(self):
        """Guard: release — a low note on a file outside the diff turned the approval into a COMMENT, which GitHub does not count as APPROVED on the head (bug D19, 20 Dec 2026)."""
        posted = node("""(() => { const seen = [];
          const payload = {event: 'APPROVE', body: 'B', comments: [{path: 'in.js', line: 3, body: 'x'}, {path: 'outside.js', line: 9, body: 'y'}]};
          const done = m.submitReview(payload, p => { if (p.comments.some(c => c.path === 'outside.js')) throw new Error('422 Line could not be resolved'); seen.push(p); }, {inDiff: ['in.js']});
          return {done, event: seen[0].event, inline: seen[0].comments.map(c => c.path), body: seen[0].body}; })()""")
        self.assertEqual(posted['event'], 'APPROVE')
        self.assertEqual(posted['inline'], ['in.js'], 'the note on a changed file keeps its thread')
        self.assertIn('outside.js:9', posted['body'], 'the outside note is said in the review body')
        self.assertEqual(posted['done'], {'event': 'APPROVE', 'inline': 1})

    def test_an_approval_dismisses_our_own_older_change_requests_and_never_a_persons(self):
        """#4713, 14 Dec 2026: GitHub kept "Changes requested" from our first review, so an approved, green PR stayed blocked (our approvals are posted as comments). The answer's shape is that PR's."""
        mark = f'<!-- claude-review sha={"b" * 40} findings=%5B%5D -->'
        def review(number, login, state, body=mark, kind='Bot'):
            return {'id': number, 'user': {'login': login, 'type': kind}, 'state': state, 'body': body}
        bot = 'github-actions[bot]'
        answer = [review(1, bot, 'CHANGES_REQUESTED'), review(2, 'someone', 'CHANGES_REQUESTED', kind='User'), review(3, bot, 'CHANGES_REQUESTED', 'another workflow'),
                  review(4, bot, 'COMMENTED'), review(5, bot, 'DISMISSED'), review(6, bot, 'CHANGES_REQUESTED')]
        def puts(findings, refuse='false', part=''):
            env = json.dumps({'PART': part, 'PR': '7', 'HEAD': HEAD, 'GITHUB_REPOSITORY': 'o/r', 'STRUCTURED': json.dumps({'summary': 's', 'findings': findings})})
            return node(f"""(() => {{ const seen = []; const run = (...a) => {{ const line = a.join(' ');
              if (line.includes('/dismissals')) {{ seen.push(line); if ({refuse}) throw new Error('HTTP 403'); return '{{}}'; }}
              if (line.includes('-X POST')) return '{{}}';
              return line.includes('/reviews') ? {json.dumps(json.dumps(answer))} : JSON.stringify({{head: {{sha: '{HEAD}'}}}}); }};
              m.post({env}, run); return seen; }})()""")
        said = puts([])
        self.assertEqual([line.split('/reviews/')[1].split('/')[0] for line in said], ['1', '6'])
        self.assertIn(f'superseded by the approval of {HEAD[:7]}', said[0])
        self.assertEqual(puts([{'severity': 'medium', 'path': 'a.py', 'line': 4, 'title': 'u', 'body': 'b'}]), [], 'changes are requested again: nothing is cleared')
        self.assertEqual(puts([], part=json.dumps({'paths': ['src/'], 'covered': 3, 'total': 5})), [], 'an approval of some paths lifts no block')
        self.assertEqual(len(puts([], refuse='true')), 2, 'a refused dismissal never turns a posted review into a red job')

    def test_a_part_of_a_big_pr_is_read_alone_and_its_approval_never_stands_for_the_whole_pr(self):
        """#4715, 14 Dec 2026: 60 files, approved with most of src/ unread. "@claude review src/ tests/" reads those paths; READY, the label and our blocks must not take its approval for the PR's. The files are that PR's."""
        files = ['CLAUDE.md', 'desktop/lib/schedule.js', 'src/places.py', 'src/press/rank.py', 'tests/unit/press/test_rank.py']
        def named(text):
            return node(f'm.pathsFrom({json.dumps(text)}, {json.dumps(files)})')
        self.assertEqual(named('src/ tests/'), {'paths': ['src/', 'tests/'], 'covered': files[2:], 'unknown': []})
        self.assertEqual(named('src, CLAUDE.md')['covered'], ['CLAUDE.md', *files[2:4]])
        self.assertEqual(named('please, again')['paths'], [], 'words that are no changed path: a whole review')
        self.assertEqual(named('sr/ src/pre -- $(x)/'), {'paths': [], 'covered': [], 'unknown': ['sr/', 'src/pre']})

        medium = [{'severity': 'medium', 'path': 'src/places.py', 'line': 4, 'title': 'u', 'body': 'b'}]
        def body(findings):
            return node(f"m.reviewPayload({{summary: 's', findings: {json.dumps(findings)}}}, '{HEAD}', {{part: {{paths: ['src/', 'tests/'], covered: 3, total: 5}}}}).body")
        def ours(text):
            return node(f"m.ourReviews([{{author: {{login: 'github-actions'}}, submittedAt: '2026-12-14T10:00:00Z', body: {json.dumps(text)}}}])")
        approved, blocked = body([]), body(medium)
        self.assertTrue(approved.startswith('**Claude review of `src/`, `tests/` only: ✅ Approve**'), approved)
        self.assertIn("Covers 3 of the PR's 5 changed files", approved)
        self.assertNotIn('claude-review sha=', approved, 'what READY (tools/ship-watch.sh) looks for')
        self.assertEqual(ours(approved), [])
        self.assertEqual([(r['verdict'], r['part'], r['findings'][0]['path']) for r in ours(blocked)], [('REQUEST_CHANGES', True, 'src/places.py')])
        self.assertEqual(go(reviews=f"[{{sha: '{HEAD}', part: true}}]")['go'], True, 'a part never stands in for the review of the whole head')
        today = json.dumps([{'reviews': {'nodes': [{'author': {'login': 'github-actions'}, 'submittedAt': '2026-12-14T10:00:00Z', 'body': text} for text in (approved, blocked)]}}])
        self.assertEqual(node(f'm.reviewsToday({today}, Date.parse("2026-12-14T15:00:00Z"))'), 2, 'a part spends the plan: it counts toward the cap')

        template = (ROOT / 'tools' / 'claude-review-prompt.md').read_text(encoding='utf-8')
        prompt = node(f"m.promptFor({{number: '7', head: '{HEAD}', base: 'main', from: '', prior: [], part: {{paths: ['src/'], covered: ['src/places.py', 'src/press/rank.py']}}}}, {json.dumps(template)})")
        self.assertIn(f'git diff origin/main...{HEAD} -- src/`', prompt)
        self.assertIn('src/places.py, src/press/rank.py', prompt)

    def test_only_our_reviews_of_today_count_toward_the_cap(self):
        mark = f'<!-- claude-review sha={HEAD} -->'
        nodes = [{'author': {'login': 'github-actions'}, 'submittedAt': '2026-11-13T10:00:00Z', 'body': mark},
                 {'author': {'login': 'github-actions'}, 'submittedAt': '2026-11-12T10:00:00Z', 'body': mark},
                 {'author': {'login': 'someone'}, 'submittedAt': '2026-11-13T11:00:00Z', 'body': mark},
                 {'author': {'login': 'github-actions'}, 'submittedAt': '2026-11-13T12:00:00Z', 'body': 'no marker'}]
        now = 'Date.parse("2026-11-13T15:00:00Z")'
        self.assertEqual(node(f"m.reviewsToday([{{reviews: {{nodes: {json.dumps(nodes)}}}}}], {now})"), 1)

    def test_a_review_of_our_app_and_an_older_one_of_actions_are_both_ours_and_nobody_elses(self):
        """15 Dec 2026 (owner: our own GitHub App): reviews are posted as jobadabra-review; those posted as github-actions stay ours, so an open PR keeps its verdict, its cap count, its notes and its blocks."""
        mark = f'**Claude review: ✅ Approve** on x\n<!-- claude-review sha={"a" * 40} findings=%5B%5D -->'
        for login, ours in (('jobadabra-review', 1), ('github-actions', 1), ('someone', 0), ('claude', 0), ('jobadabra-review-x', 0)):
            review = {'author': {'login': login}, 'submittedAt': '2026-12-15T10:00:00Z', 'body': mark}
            thread = {'isResolved': False, 'comments': {'nodes': [{'author': {'login': login}, 'pullRequestReview': {'body': mark}}]}}
            rest = {'id': 1, 'user': {'login': f'{login}[bot]'}, 'state': 'CHANGES_REQUESTED', 'body': mark}
            got = node(f"[m.ourReviews([{json.dumps(review)}]).length, m.reviewsToday([{{reviews: {{nodes: [{json.dumps(review)}]}}}}], Date.parse('2026-12-15T12:00:00Z')), m.openNotes([{json.dumps(thread)}]), m.blockingReviews([{json.dumps(rest)}]).length]")
            self.assertEqual(got, [ours] * 4, login)
        person = {'id': 1, 'user': {'login': 'jobadabra-review'}, 'state': 'CHANGES_REQUESTED', 'body': mark}
        self.assertEqual(node(f'm.blockingReviews([{json.dumps(person)}])'), [], 'a person with the name is not the app')

    def test_only_the_posting_step_gets_the_apps_token_and_a_missing_key_falls_back(self):
        """The model's own step keeps the job's token; no key, or a token GitHub refuses, posts as github-actions as before."""
        text = (ROOT / '.github' / 'workflows' / 'claude-review-shared.yml').read_text(encoding='utf-8')
        steps = {part.split('\n', 1)[0].strip(): part for part in text.split('      - name: ')[1:]}
        token = "${{ steps.app.outputs.token || github.token }}"
        self.assertEqual([name for name, part in steps.items() if 'steps.app.outputs.token' in part], ['Post the one review'])
        self.assertIn(f'GH_TOKEN: {token}', steps['Post the one review'])
        make = steps["The review app's token"]
        for part in ("steps.token.outputs.app == 'true'", 'continue-on-error: true', 'actions/create-github-app-token@v3', 'client-id: ${{ vars.CLAUDE_REVIEW_APP_CLIENT_ID }}', 'private-key: ${{ secrets.CLAUDE_REVIEW_APP_PRIVATE_KEY }}',
                     'permission-pull-requests: write', 'permission-contents: read'):
            self.assertIn(part, make)
        self.assertEqual(make.count('permission-'), 2)
        self.assertRegex(text, r'CLAUDE_REVIEW_APP_PRIVATE_KEY: \{required: false\}')

    def test_the_action_accepts_the_bot_that_pr_verdict_dispatches_as(self):
        """Run 43525125910 (13 Nov 2026): the green-head review is started by pr-verdict.yml, actor github-actions; without allowed_bots the action failed "Workflow initiated by non-human actor"."""
        text = (ROOT / '.github' / 'workflows' / 'claude-review-shared.yml').read_text(encoding='utf-8')
        self.assertRegex(text, r'(?m)^\s+allowed_bots: github-actions\s*$')
        self.assertNotIn("allowed_bots: '*'", text)

    def test_a_plan_limit_is_a_skipped_review_not_a_red_job_and_any_other_failure_stays_red(self):
        """13 Nov 2026 (owner's Telegram: 90% of CI's Claude week used): when the plan is out the review job ends green with one clear line; a real error still fails the job. Only the run's LAST result message
        decides (Gitar's finding on #4119): a transcript that merely mentions a quota or a 429 must not turn a real failure into a skip."""
        with tempfile.TemporaryDirectory() as tmp:
            def failed(messages):
                file = Path(tmp) / 'execution.json'
                file.write_text(json.dumps(messages), encoding='utf-8')
                env = {**os.environ, 'PR': '7', 'EXECUTION_FILE': str(file), 'GITHUB_STEP_SUMMARY': str(Path(tmp) / 'summary.md'), 'GITHUB_REPOSITORY': ''}
                return subprocess.run(['node', TOOL, 'failed'], capture_output=True, text=True, env=env, timeout=30)
            soft = failed([{'type': 'result', 'is_error': True, 'result': 'Claude AI usage limit reached|1700000000'}])
            self.assertEqual(soft.returncode, 0)
            self.assertIn('plan limit is reached', soft.stdout)
            talks_about_quotas = {'type': 'user', 'message': {'content': 'the diff adds a quota check and retries on 429 too many requests, rate limit reached'}}
            self.assertNotEqual(failed([talks_about_quotas, {'type': 'result', 'is_error': True, 'result': 'Unsupported event type: push'}]).returncode, 0)
            self.assertNotEqual(failed([talks_about_quotas]).returncode, 0, 'no error result at all is not a plan limit')
            # Runs 49474812275, 49474666233 (15 Dec 2026): the plan's weekly limit answered in 3 s, 0 cost, 1 turn, in words the check did not know. Its words now count; the shape alone never does:
            # a bad or expired token ends the same way and must stay red (Claude review on #4775).
            weekly = {'type': 'result', 'subtype': 'success', 'is_error': True, 'num_turns': 1, 'total_cost_usd': 0, 'duration_ms': 2900, 'result': "You've hit your weekly limit · resets Dec 18"}
            self.assertEqual(failed([weekly]).returncode, 0)
            self.assertIn('plan limit is reached', failed([weekly]).stdout)
            for words in ('Invalid API key · Please run /login', 'OAuth token has expired', 'API Error: 401 authentication_error', 'Model not available'):
                self.assertNotEqual(failed([{**weekly, 'result': words}]).returncode, 0, words)
            self.assertNotEqual(failed([{**weekly, 'is_error': False}]).returncode, 0, 'a result without an error is not a plan limit')

    def test_a_limit_on_the_first_plan_moves_the_review_to_the_second_and_nothing_else_does(self):
        """Guard: money — the owner's second plan is spent only when the first one is at its limit (owner, 21 Dec 2026: "make an automatic switch for the Github PR review, when one has reached the limit")."""
        with tempfile.TemporaryDirectory() as tmp:
            def second(result, token='true'):
                file, out = Path(tmp) / 'execution.json', Path(tmp) / 'out'
                file.write_text(json.dumps([{'type': 'result', 'is_error': True, 'result': result}]), encoding='utf-8')
                out.write_text('', encoding='utf-8')
                env = {**os.environ, 'EXECUTION_FILE': str(file), 'SECOND': token, 'GITHUB_OUTPUT': str(out), 'GITHUB_STEP_SUMMARY': str(Path(tmp) / 'summary.md')}
                subprocess.run(['node', TOOL, 'second'], capture_output=True, text=True, env=env, timeout=30, check=True)
                return out.read_text(encoding='utf-8').strip()
            weekly = "You've hit your weekly limit · resets Dec 24"
            self.assertEqual(second(weekly), 'second=true')
            self.assertEqual(second(weekly, 'false'), 'second=false', 'no second token: skipped as before')
            self.assertEqual(second('OAuth token has expired'), 'second=false', 'a real failure stays red and visible')
        text = (ROOT / '.github' / 'workflows' / 'claude-review-shared.yml').read_text(encoding='utf-8')
        self.assertEqual(text.count('claude_args: ${{ env.REVIEW_ARGS }}'), 2, 'both plans review with the same model and read-only tools')
        self.assertEqual(text.count('allowed_bots: github-actions'), 2)
        self.assertIn("steps.claude2.outcome == 'failure' && (steps.claude2.outputs.execution_file || 'none')", text, "a broken second token is red, never read as the first plan's limit")

    def test_a_skipped_review_leaves_one_note_on_the_pr_per_head(self):
        """Gitar's finding on #4119: nothing on the PR said why READY never came. The note carries a marker, so a second skip of the same head posts nothing."""
        pr = lambda comments: {'data': {'repository': {'pullRequest': {'number': 7, 'state': 'OPEN', 'isDraft': False, 'title': 't', 'headRefOid': HEAD, 'baseRefName': 'main', 'headRepository': {'nameWithOwner': 'o/r'},
              'commits': {'nodes': []}, 'reviews': {'nodes': []}, 'comments': {'nodes': [{'body': c} for c in comments]}, 'labels': {'nodes': []}}}}}
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / 'execution.json'
            file.write_text(json.dumps([{'type': 'result', 'is_error': True, 'result': 'usage limit reached'}]), encoding='utf-8')
            env = json.dumps({'PR': '7', 'HEAD': HEAD, 'GITHUB_REPOSITORY': 'o/r', 'EXECUTION_FILE': str(file), 'GITHUB_STEP_SUMMARY': str(Path(tmp) / 's.md')})
            def notes(existing):
                answer = json.dumps(json.dumps(pr(existing)))
                return node(f"(() => {{ const seen = []; const run = (...a) => {{ seen.push(a[0] + ' ' + a[1]); return a[1] === 'graphql' ? {answer} : ''; }}; m.failed({env}, run); return seen.filter(x => x.startsWith('pr comment')).length; }})()")
            self.assertEqual(notes([]), 1)
            self.assertEqual(notes([f'Claude review skipped\n<!-- claude-review-skipped sha={HEAD} -->']), 0)
            # Any other failure leaves its own note once per head (the label reads it as "review failed") and the job still fails.
            file.write_text(json.dumps([{'type': 'result', 'is_error': True, 'num_turns': 1, 'total_cost_usd': 0, 'result': 'Invalid API key'}]), encoding='utf-8')
            broke = lambda existing: node(f"(() => {{ const seen = []; const run = (...a) => {{ seen.push(a.join(' ')); return a[1] === 'graphql' ? {json.dumps(json.dumps(pr(existing)))} : ''; }}; let red = false; try {{ m.failed({env}, run); }} catch {{ red = true; }} return [red, seen.filter(x => x.startsWith('pr comment')).map(x => x.includes('claude-review-failed sha={HEAD}'))]; }})()")
            self.assertEqual(broke([]), [True, [True]])
            self.assertEqual(broke([f'failed\n<!-- claude-review-failed sha={HEAD} -->']), [True, []])

    def test_a_push_is_reviewed_only_where_the_prs_own_change_differs(self):
        approved, differs = "last: {sha: 'abc', verdict: 'APPROVE'}", "diff: {changed: ['a.js']}"
        self.assertEqual(node(f"m.rereview({{{approved}, {differs}, linear: true}})"), {'from': 'abc'})
        self.assertEqual(node(f"m.rereview({{{approved}, {differs}}})"), {'files': ['a.js']}, 'a merge or a rebase: only the files, never main\'s commits')
        self.assertEqual(node(f"m.rereview({{{approved}, diff: {{changed: []}}}})"), {'carry': True})
        self.assertEqual(node(f"m.rereview({{{approved}, diff: {{changed: []}}, notes: 1}})"), {}, 'an open note: nothing carries over')
        self.assertEqual(node("m.rereview({last: {sha: 'abc', verdict: 'REQUEST_CHANGES'}, diff: {changed: []}})"), {})
        self.assertEqual(node(f"m.rereview({{{approved}, diff: null, linear: true}})"), {}, 'not compared: the whole PR')

    def test_the_prompt_carries_the_repositorys_own_rules_read_at_run_time(self):
        with tempfile.TemporaryDirectory() as tmp:
            for name, text in (('review/b-rule.md', 'RULE B text'), ('review/a-rule.md', 'RULE A text'), ('review/deep/c-rule.markdown', 'RULE C text'), ('review/notes.txt', 'not a rule'),
                               ('instructions/all.md', 'FOR EVERY AGENT'), ('config/approve.md', 'Approve only if nothing is open.'), ('config/risk.md', 'not read')):
                file = Path(tmp) / '.gitar' / name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(text, encoding='utf-8')
            found = node(f"m.gitarRules({json.dumps(tmp)})")
        self.assertEqual(found['files'], ['.gitar/review/a-rule.md', '.gitar/review/b-rule.md', '.gitar/review/deep/c-rule.markdown', '.gitar/instructions/all.md', '.gitar/config/approve.md'])
        for text in ('RULE A text', 'RULE B text', 'RULE C text', 'FOR EVERY AGENT'):
            self.assertIn(text, found['rules'])
        self.assertNotIn('not a rule', found['rules'])
        self.assertEqual(found['approval'], 'Approve only if nothing is open.')
        self.assertEqual(node("m.gitarRules('/no/such/folder')"), {'rules': '', 'approval': '', 'files': []}, 'jobadabra-web has no .gitar folder (14 Dec 2026)')
        self.assertIn('.gitar/config/approve.md', node(f"m.gitarRules({json.dumps(str(ROOT))}).files"), 'this repository\'s own approval rule')
        template = (ROOT / 'tools' / 'claude-review-prompt.md').read_text(encoding='utf-8')
        self.assertIn('{{rules}}', template)
        prompt = node(f"m.promptFor({{number: '7', head: '{HEAD}', base: 'main', from: '', prior: [], rules: 'RULE A text', approval: 'nothing open'}}, {json.dumps(template)})")
        self.assertIn('RULE A text', prompt)
        self.assertIn('nothing open', prompt)
        self.assertNotIn('{{', prompt)

    def test_every_read_of_the_reviews_asks_for_the_newest_ones(self):
        """Gitar's findings on #4131: READY and the label pick the newest Claude review, so a read of the reviews must be a window of the NEWEST (`last`), never the oldest (`first`)."""
        review_query = (ROOT / 'tools' / 'claude-review.mjs').read_text(encoding='utf-8')
        self.assertIn('reviews(last: 100) { nodes { author { login } submittedAt body } }', review_query)
        graphql_view = (ROOT / 'tools' / 'pr-rest-lib.sh').read_text(encoding='utf-8')
        self.assertIn('reviews(last:100)@include(if:$full)', graphql_view)
        self.assertNotIn('reviews(first:', graphql_view)

    def test_the_comment_ask_is_at_claude_review_and_nothing_looser(self):
        """Gitar's finding on the cr 3b PR: a loose "contains review" spent the plan on "@claude please don't review"; the owner's "@claude  review" (two spaces, #4144) must start one. Runs the plan job's step script."""
        text = (ROOT / '.github' / 'workflows' / 'claude-review.yml').read_text(encoding='utf-8')
        block = text.split('\n  plan:\n', 1)[1].split('        run: |\n', 1)[1].split('\n\n  review:', 1)[0]   # the plan job's one step; no YAML parser on every machine
        step = '\n'.join(line[10:] for line in block.split('\n'))
        def asks(body):
            with tempfile.TemporaryDirectory() as tmp:
                out = Path(tmp) / 'out'
                out.write_text('')
                env = {**os.environ, 'INPUT_PRS': '', 'COMMENT_PR': '7', 'COMMENT_BODY': body, 'GITHUB_OUTPUT': str(out)}
                subprocess.run(['bash', '-c', step], env=env, capture_output=True, text=True, timeout=30, check=True)
                said = out.read_text()
                self.paths = next((line[6:] for line in said.splitlines() if line.startswith('paths=')), '')
                return 'go=true' in said
        for yes in ('@claude review', '@claude  review', '@claude, review', '@claude: review', '@claude\treview', '@Claude Review please', '@claude review\nmore text'):
            self.assertTrue(asks(yes), yes)
        for body, paths in (('@claude review src/ tests/', 'src/ tests/'), ('@claude, review  src/\r\nmore text', 'src/'), ('@claude review', ''), ('@claude review\nsrc/', '')):
            self.assertTrue(asks(body), body)
            self.assertEqual(self.paths, paths, body)
        for no in ("@claude please don't review", '@claudette review', '@claude-bot review', '@claude reviewing', 'thanks, @claude review', '@claude', 'review @claude', '@claude;review', '@claude,review'):
            self.assertFalse(asks(no), no)

    def test_every_push_starts_the_review_by_one_trigger_and_the_green_hand_over_is_gone(self):
        """Owner, 14 Nov 2026 ("On every push, in parallel with CI"): a pull_request_target push of a non-draft PR dispatches this workflow with the head's sha, once; pr-verdict no longer dispatches it after green (one trigger)."""
        caller = (ROOT / '.github' / 'workflows' / 'claude-review.yml').read_text(encoding='utf-8')
        self.assertIn('types: [opened, synchronize, reopened, ready_for_review]', caller)
        self.assertIn("if: github.event_name == 'pull_request_target' && !(github.event.pull_request.draft && startsWith(github.event.pull_request.head.ref, 'fixer/'))", caller)
        self.assertIn('gh workflow run claude-review.yml -R "$GITHUB_REPOSITORY" -f prs="$PR" -f sha="$HEAD"', caller)
        self.assertIn("format(' @ {0}', inputs.sha)", caller.split('\n', 2)[1], 'the run name says the head, so a retry can tell it was started')
        verdict = (ROOT / '.github' / 'workflows' / 'pr-verdict.yml').read_text(encoding='utf-8')
        self.assertNotIn('claude-review.yml', verdict, 'one trigger: the after-green dispatch is gone')
        self.assertNotIn('hand_over_green', (ROOT / 'tools' / 'pr-verdict.py').read_text(encoding='utf-8'))

    def test_a_dispatch_github_failed_is_tried_again_never_on_a_4xx_and_never_twice_for_one_head(self):
        """31 Dec 2026, #5552: one HTTP 500 left the PR without a review. Runs the start job's step with a stand-in gh."""
        text = (ROOT / '.github' / 'workflows' / 'claude-review.yml').read_text(encoding='utf-8')
        block = text.split('\n  start:\n', 1)[1].split('        run: |\n', 1)[1].split('\n\n  plan:', 1)[0]
        step = '\n'.join(line[10:] for line in block.split('\n'))
        stub = '''sleep() { :; }
gh() {
  if [ "$1 $2" = "run list" ]; then echo list >> calls; [ -z "$LIST_FAILS" ] || return 1; printf '%s\\n' "$RUNS"; return 0; fi
  echo dispatch >> calls; n=$(grep -c dispatch calls); said=$(printf '%s' "$ANSWERS" | cut -d'|' -f"$n")
  [ "$said" = ok ] && return 0; echo "could not create workflow dispatch event: $said" >&2; return 1
}
'''
        def run(answers, runs='', list_fails=''):
            with tempfile.TemporaryDirectory() as tmp:
                env = {**os.environ, 'PR': '7', 'HEAD': 'abc', 'GITHUB_REPOSITORY': 'o/r', 'ANSWERS': answers, 'RUNS': runs, 'LIST_FAILS': list_fails}
                done = subprocess.run(['bash', '-e', '-c', stub + step], cwd=tmp, env=env, capture_output=True, text=True, encoding='utf-8', timeout=30)
                calls = (Path(tmp) / 'calls').read_text().split()
            return done.returncode, calls.count('dispatch')
        self.assertEqual(run('ok'), (0, 1))
        self.assertEqual(run('HTTP 500|ok'), (0, 2))
        self.assertEqual(run('connection reset|HTTP 502|ok'), (0, 3))
        self.assertEqual(run('HTTP 422|ok'), (1, 1))
        self.assertEqual(run('HTTP 429|ok'), (1, 1))
        self.assertEqual(run('HTTP 500|HTTP 403|ok'), (1, 2))
        self.assertEqual(run('HTTP 500|ok', runs='Claude review · 7 @ abc'), (0, 1), 'the 500 had started it')
        self.assertEqual(run('HTTP 500|ok', runs='Claude review · 7 @ old\nClaude review · 77 @ abc'), (0, 2), 'another head or PR is not this one')
        self.assertEqual(run('HTTP 500|ok', list_fails='1'), (1, 1), 'unknown: never a second start')
        self.assertEqual(run('HTTP 500|HTTP 500|HTTP 500|HTTP 500|ok'), (1, 4))


if __name__ == '__main__':
    unittest.main()
