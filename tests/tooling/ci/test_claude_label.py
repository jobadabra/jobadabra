"""Guard: release — READY (tools/ship-watch.sh) and the PR list read the "Claude: …" label, so it must be a pure function of the newest Claude review and the head: "approved" only for the head that review looked at,
never from GitHub's review state (an Approve posted by Actions is a COMMENT), with no "reviewing" state (14 Nov 2026: the one state with a second writer; 4 Gitar rounds on #4124-#4134): the same inputs always give the same label, whichever writer runs. Runs tools/claude-label.mjs under node with a fake gh."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TOOL = (ROOT / 'tools' / 'claude-label.mjs').as_posix()
REVIEW = (ROOT / 'tools' / 'claude-review.mjs').as_posix()
A, B = 'a' * 40, 'b' * 40


def node(expr, tool=TOOL):
    code = f"import('{tool}').then(m => console.log(JSON.stringify({expr})))"
    return json.loads(subprocess.run(['node', '-e', code], capture_output=True, text=True, check=True, timeout=30).stdout.strip().splitlines()[-1])


@unittest.skipUnless(shutil.which('node'), 'needs node')
class ClaudeLabelTest(unittest.TestCase):
    def test_every_state_from_the_newest_review_and_the_head(self):
        cases = [([], A, 'Claude: not reviewed'),
                 ([{'sha': A, 'verdict': 'APPROVE'}], A, 'Claude: approved'),
                 ([{'sha': A, 'verdict': 'REQUEST_CHANGES'}], A, 'Claude: changes requested'),
                 ([{'sha': A, 'verdict': 'APPROVE'}], B, 'Claude: approved · not re-reviewed'),
                 ([{'sha': A, 'verdict': 'REQUEST_CHANGES'}], B, 'Claude: changes requested · not re-reviewed'),
                 ([{'sha': A, 'verdict': 'REQUEST_CHANGES'}, {'sha': B, 'verdict': 'APPROVE'}], B, 'Claude: approved')]   # the newest review decides
        for reviews, head, label in cases:
            self.assertEqual(node(f"m.wantedLabel({json.dumps(reviews)}, '{head}')"), label, (reviews, head))

    def test_a_headline_that_is_not_an_approve_reads_as_changes_requested(self):
        """ourReviews fails closed: a truncated or edited body is never an approval."""
        for text, verdict in (('**Claude review: ✅ Approve** on x', 'APPROVE'), ('**Claude review: ⛔ Request changes** on x', 'REQUEST_CHANGES'), ('looks fine to me', 'REQUEST_CHANGES')):
            review = {'author': {'login': 'github-actions'}, 'submittedAt': '2026-11-13T10:00:00Z', 'body': f'{text}\n<!-- claude-review sha={A} -->'}
            got = node(f'm.ourReviews([{json.dumps(review)}])', REVIEW)
            self.assertEqual([r['verdict'] for r in got], [verdict], text)

    def test_the_daily_cap_note_reads_as_the_limit_today_only(self):
        """web #952, 1 Jan 2027: 60 reviews a day reached, one note and no label."""
        note = 'Claude review cap reached today (60 reviews); no review of this head.\n\n<!-- claude-review-cap 2027-01-01 -->'
        self.assertEqual(node(f"m.stoppedOf({json.dumps([note])}, '{A}', '2027-01-01')"), 'limit')
        self.assertEqual(node(f"m.stoppedOf({json.dumps([note])}, '{A}', '2027-01-02')"), '')
        self.assertEqual(node(f"m.stoppedOf({json.dumps([note, f'<!-- claude-review-failed sha={A} -->'])}, '{A}', '2027-01-01')"), 'failed')

    def test_a_head_skipped_on_the_plan_limit_or_failed_says_so_until_it_is_reviewed(self):
        """15 Dec 2026 (#4772-#4774, coordinator 27): the plan was out and the label said "not reviewed"; the skip note of THIS head now reads as "limit reached". A review of the head wins over the
        skip, and a skip of an older head says nothing about the new one."""
        A, B = 'a' * 40, 'b' * 40
        self.assertEqual(node(f"m.wantedLabel([], '{A}', 0, 'limit')"), 'Claude: limit reached')
        self.assertEqual(node(f"m.wantedLabel([{{sha: '{B}', verdict: 'APPROVE'}}], '{A}', 0, 'limit')"), 'Claude: limit reached')
        self.assertEqual(node(f"m.wantedLabel([], '{A}', 0, 'failed')"), 'Claude: review failed')
        self.assertEqual(node(f"m.wantedLabel([{{sha: '{A}', verdict: 'APPROVE'}}], '{A}', 0, 'failed')"), 'Claude: approved')
        self.assertEqual(node(f"m.wantedLabel([], '{A}')"), 'Claude: not reviewed')
        pr = lambda comments: {'data': {'repository': {'pullRequest': {'number': 7, 'state': 'OPEN', 'isDraft': False, 'title': 't', 'headRefOid': A, 'baseRefName': 'main', 'headRepository': {'nameWithOwner': 'o/r'},
              'commits': {'nodes': []}, 'reviews': {'nodes': []}, 'reviewThreads': {'nodes': []}, 'comments': {'nodes': [{'body': c} for c in comments]}, 'labels': {'nodes': [{'name': 'Claude: limit reached'}]}}}}}
        skip, fail = f'skipped\n<!-- claude-review-skipped sha={A} -->', f'failed\n<!-- claude-review-failed sha={A} -->'
        for comments, label in [([skip], 'Claude: limit reached'), ([f'skipped\n<!-- claude-review-skipped sha={B} -->'], 'Claude: not reviewed'), ([skip, fail], 'Claude: review failed'), ([fail, skip], 'Claude: limit reached')]:
            answer = json.dumps(json.dumps(pr(comments)))
            self.assertEqual(node(f"m.sync('o/r', 7, (...a) => a[1] === 'graphql' ? {answer} : '', true)"), label)

    def test_the_label_is_set_alone_removing_the_other_claude_labels_and_created_once(self):
        calls = node("(() => { const seen = []; m.setLabel('o/r', 7, 'Claude: approved', ['Claude: not reviewed', 'bug'], (...a) => { seen.push(a.slice(0, 3).join(' ')); if (a[0] === 'pr' && a.includes('--add-label') && seen.filter(s => s.startsWith('pr edit')).length === 1) throw new Error(\"'Claude: approved' not found\"); }); return seen; })()")
        self.assertEqual(calls, ['pr edit 7', 'label create Claude: approved', 'pr edit 7', 'pr edit 7'])   # add (refused: no such label), create, add again, remove "not reviewed"; "bug" untouched

    def test_a_writer_that_read_before_the_review_landed_corrects_itself(self):
        """Gitar's finding on #4119: the review job and pr-labels both write the label; a stale read must converge on the newest review."""
        def pr(reviews, labels):
            nodes = [{'author': {'login': 'github-actions'}, 'submittedAt': '2026-11-13T10:00:00Z', 'body': f'**Claude review: ✅ Approve** on x\n<!-- claude-review sha={A} -->'} for _ in reviews]
            return {'data': {'repository': {'pullRequest': {'number': 7, 'state': 'OPEN', 'isDraft': False, 'title': 't', 'headRefOid': A, 'baseRefName': 'main', 'headRepository': {'nameWithOwner': 'o/r'},
                    'commits': {'nodes': []}, 'reviews': {'nodes': nodes}, 'comments': {'nodes': []}, 'labels': {'nodes': [{'name': n} for n in labels]}}}}}
        reads = [pr([], []), pr([1], ['Claude: not reviewed']), pr([1], ['Claude: approved'])]   # the review lands between the first and second read
        script = ("(() => { const reads = %s; const seen = []; const run = (...a) => { if (a[1] === 'graphql') return JSON.stringify(reads.shift()); seen.push(a.slice(0, 5).join(' ')); return ''; };"
                  " return [m.sync('o/r', 7, run, true), seen]; })()") % json.dumps(reads)
        wanted, seen = node(script)
        self.assertEqual(wanted, 'Claude: approved')
        self.assertEqual(seen, ['pr edit 7 --add-label Claude: not reviewed', 'pr edit 7 --add-label Claude: approved', 'pr edit 7 --remove-label Claude: not reviewed'])

    def test_off_really_is_off_no_label_is_written_and_every_claude_label_is_removed(self):
        """14 Nov 2026 (owner: "disable Claude for now"): a repository without CLAUDE_REVIEW_ENABLED=true keeps no "Claude: …" label, so none can hold a PR out of READY."""
        self.assertEqual(node("[m.enabled({}), m.enabled({CLAUDE_REVIEW_ENABLED: ''}), m.enabled({CLAUDE_REVIEW_ENABLED: 'false'}), m.enabled({CLAUDE_REVIEW_ENABLED: 'TRUE'}), m.enabled({CLAUDE_REVIEW_ENABLED: 'true'})]"), [False, False, False, False, True])
        pr = {'data': {'repository': {'pullRequest': {'number': 7, 'state': 'OPEN', 'isDraft': False, 'title': 't', 'headRefOid': A, 'baseRefName': 'main', 'headRepository': {'nameWithOwner': 'o/r'},
              'commits': {'nodes': []}, 'reviews': {'nodes': []}, 'comments': {'nodes': []}, 'labels': {'nodes': [{'name': 'Claude: not reviewed'}, {'name': 'Gitar: approved'}]}}}}}
        script = ("(() => { const reads = [%s, %s]; const seen = []; const run = (...a) => { if (a[1] === 'graphql') return JSON.stringify(reads.shift()); seen.push(a.slice(0, 5).join(' ')); return ''; };"
                  " return [m.sync('o/r', 7, run, false), seen]; })()") % (json.dumps(pr), json.dumps(json.loads(json.dumps(pr).replace('{"name": "Claude: not reviewed"}, ', ''))))
        wanted, seen = node(script)
        self.assertEqual(wanted, '')
        self.assertEqual(seen, ['pr edit 7 --remove-label Claude: not reviewed'])   # nothing added, "Gitar: approved" untouched

    def test_a_push_during_a_review_leaves_no_reviewing_and_the_same_inputs_give_the_same_label(self):
        """No writer can leave a "reviewing" label, and a stray one (written by an earlier build) is removed; a second writer on the same inputs changes nothing."""
        def read(labels):
            return {'data': {'repository': {'pullRequest': {'number': 7, 'state': 'OPEN', 'isDraft': False, 'title': 't', 'headRefOid': B, 'baseRefName': 'main', 'headRepository': {'nameWithOwner': 'o/r'},
                    'commits': {'nodes': []}, 'reviews': {'nodes': [{'author': {'login': 'github-actions'}, 'submittedAt': '2026-11-14T10:00:00Z', 'body': f'**Claude review: ✅ Approve** on x\n<!-- claude-review sha={A} -->'}]},
                    'comments': {'nodes': []}, 'labels': {'nodes': [{'name': n} for n in labels]}}}}}
        script = ("(() => { const run = (...a) => { if (a[1] === 'graphql') return JSON.stringify(%s); seen.push(a.slice(0, 5).join(' ')); return ''; }; const seen = [];"
                  " const first = m.sync('o/r', 7, run, true); const calls = seen.splice(0); return [first, calls, m.wantedLabel([{sha: '%s', verdict: 'APPROVE'}], '%s'), m.LABELS.reviewing || null]; })()") % (json.dumps(read(['Claude: reviewing', 'Claude: approved'])), A, B)
        first, calls, wanted, reviewing = node(script)
        self.assertEqual(first, 'Claude: approved · not re-reviewed', 'the head moved past the reviewed one: a push during a review')
        self.assertIn('pr edit 7 --remove-label Claude: reviewing', calls)
        self.assertEqual(wanted, first, 'the same reviews and head give the same label from any writer')
        self.assertIsNone(reviewing, 'there is no "reviewing" label definition')

    def test_open_notes_of_ours_show_beside_the_approval_and_go_when_resolved(self):
        """Owner, 15 Dec 2026 ("Label shows open notes", #4758): an approval with a low finding read plain "approved" and hid the open thread. Only our reviewer's unresolved threads count, and only on an approved current head."""
        ok = [{'sha': A, 'verdict': 'APPROVE'}]
        for notes, label in ((0, 'Claude: approved'), (1, 'Claude: 1 note to fix'), (3, 'Claude: 3 notes to fix')):
            self.assertEqual(node(f"m.wantedLabel({json.dumps(ok)}, '{A}', {notes})"), label)
        self.assertEqual(node(f"m.wantedLabel({json.dumps(ok)}, '{B}', 2)"), 'Claude: approved · not re-reviewed')
        self.assertEqual(node(f"m.wantedLabel([{{sha: '{A}', verdict: 'REQUEST_CHANGES'}}], '{A}', 2)"), 'Claude: changes requested')
        ours = f'**Claude review: ✅ Approve** on x\n<!-- claude-review sha={A} -->'

        def thread(resolved, login='github-actions', body=ours):
            return {'isResolved': resolved, 'comments': {'nodes': [{'author': {'login': login}, 'pullRequestReview': {'body': body}}]}}
        threads = [thread(False), thread(True), thread(False, 'sam'), thread(False, body='another workflow'), {'isResolved': False, 'comments': {'nodes': []}}]
        self.assertEqual(node(f'm.openNotes({json.dumps(threads)})', REVIEW), 1)
        self.assertEqual(node(f'm.openNotes({json.dumps([dict(thread(False), isOutdated=True)])})', REVIEW), 1, 'a note whose line moved stays open until someone resolves it')

    def test_only_low_notes_open_reads_approved_with_the_notes_later(self):
        """Owner, 22 Dec 2026 ("Yes, collect them"): low notes are fixed later, together. A high, medium or unreadable note still reads "to fix"."""
        ok = f'**Claude review: ✅ Approve** on x\n<!-- claude-review sha={A} -->'

        def thread(first_line, resolved=False):
            return {'isResolved': resolved, 'comments': {'nodes': [{'author': {'login': 'github-actions'}, 'body': first_line + '\n\nwhy', 'pullRequestReview': {'body': ok}}]}}
        low, medium, high = thread('⚪ **low**: a'), thread('🟠 **medium**: b'), thread('🔴 **high**: c')
        for threads, held in (([low, low], 0), ([low, medium], 1), ([high], 1), ([thread('a note with no severity')], 1), ([thread('🟠 **medium**: b', True), low], 0), ([thread('the word **low** further in')], 1)):
            self.assertEqual(node(f'm.heldNotes({json.dumps(threads)})', REVIEW), held, threads)
        reviews = json.dumps([{'sha': A, 'verdict': 'APPROVE'}])
        self.assertEqual(node(f"m.wantedLabel({reviews}, '{A}', 1, '', 0)"), 'Claude: approved · 1 small note later')
        self.assertEqual(node(f"m.wantedLabel({reviews}, '{A}', 2, '', 0)"), 'Claude: approved · 2 small notes later')
        self.assertEqual(node(f"m.wantedLabel({reviews}, '{A}', 2, '', 1)"), 'Claude: 2 notes to fix')
        self.assertEqual(node(f"m.wantedLabel({reviews}, '{B}', 2, '', 0)"), 'Claude: approved · not re-reviewed')
        seen = node("(() => { const seen = []; m.setLabel('o/r', 7, 'Claude: approved · 2 small notes later', ['Claude: 2 notes to fix'], (...a) => { seen.push(a.join(' ')); return ''; }); return seen; })()")
        self.assertEqual(sorted(seen), ['pr edit 7 --add-label Claude: approved · 2 small notes later -R o/r', 'pr edit 7 --remove-label Claude: 2 notes to fix -R o/r'])

    def read(self, threads, labels, number=7):
        mark = f'**Claude review: ✅ Approve** on x\n<!-- claude-review sha={A} -->'
        nodes = [{'isResolved': r, 'comments': {'nodes': [{'author': {'login': 'github-actions'}, 'pullRequestReview': {'body': mark}}]}} for r in threads]
        return {'data': {'repository': {'pullRequest': {'number': number, 'state': 'OPEN', 'isDraft': False, 'title': 't', 'headRefOid': A, 'baseRefName': 'main', 'headRepository': {'nameWithOwner': 'o/r'},
                'reviews': {'nodes': [{'author': {'login': 'github-actions'}, 'submittedAt': '2026-12-15T10:00:00Z', 'body': mark}]}, 'reviewThreads': {'nodes': nodes}, 'comments': {'nodes': []},
                'labels': {'nodes': [{'name': n} for n in labels]}}}}}

    def test_the_notes_label_is_created_once_replaces_the_plain_one_and_flips_back(self):
        script = ("(() => { const reads = %s, seen = []; let made = false; const run = (...a) => { if (a[1] === 'graphql') return JSON.stringify(reads.shift()); seen.push(a.slice(0, 5).join(' '));"
                  " if (a[0] === 'label') made = true; if (a[3] === '--add-label' && a[4].includes('to fix') && !made) throw new Error(`'${a[4]}' not found`); return ''; }; return [m.sync('o/r', 7, run, true), seen]; })()")
        wanted, seen = node(script % json.dumps([self.read([False, False], ['Claude: approved']), self.read([False, False], ['Claude: 2 notes to fix'])]))
        self.assertEqual(wanted, 'Claude: 2 notes to fix')
        self.assertEqual([s for s in seen if s.startswith('label')], ['label create Claude: 2 notes to fix --color e36209'])
        self.assertIn('pr edit 7 --remove-label Claude: approved', seen)
        wanted, seen = node(script % json.dumps([self.read([True, True], ['Claude: 2 notes to fix']), self.read([True, True], ['Claude: approved'])]))
        self.assertEqual(wanted, 'Claude: approved')
        self.assertEqual(sorted(seen), ['pr edit 7 --add-label Claude: approved', 'pr edit 7 --remove-label Claude: 2 notes to fix'])

    def test_the_recount_reads_only_the_prs_that_show_open_notes(self):
        """GitHub starts no workflow when a thread is resolved, so the tick and a push to main recount; a PR without the notes label costs no read."""
        listed = [{'number': 7, 'labels': [{'name': 'Claude: approved · 1 note open'}]}, {'number': 8, 'labels': [{'name': 'Claude: approved'}]}, {'number': 9, 'labels': []}]
        script = ("(() => { const reads = %s, seen = []; const run = (...a) => { if (a[1] === 'graphql') return JSON.stringify(reads.shift()); if (a[1] === 'list') return JSON.stringify(%s); seen.push(a.slice(0, 5).join(' ')); return ''; };"
                  " return [m.recount('o/r', run, true), reads.length, seen]; })()") % (json.dumps([self.read([True], ['Claude: approved · 1 note open']), self.read([True], ['Claude: approved'])]), json.dumps(listed))
        numbers, unread, seen = node(script)
        self.assertEqual((numbers, unread), ([7], 0))
        self.assertIn('pr edit 7 --add-label Claude: approved', seen)

    def test_the_shared_workflow_recounts_on_the_tick_and_on_a_push_to_main(self):
        text = (ROOT / '.github' / 'workflows' / 'pr-labels-shared.yml').read_text(encoding='utf-8')
        step = text[text.index('- name: Recount the open notes'):].split('- name:', 2)[1]
        for part in ("github.event_name == 'push'", "github.event_name == 'workflow_dispatch'", 'tools/claude-label.mjs notes', 'CLAUDE_REVIEW_ENABLED'):
            self.assertIn(part, step)


if __name__ == '__main__':
    unittest.main()
