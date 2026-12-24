"""Every stable release goes to the stores: its extension to the Chrome Web Store, its Windows app to the Microsoft Store (#2134 made the Store copy update only from there), (owner, 26 Oct 2026: "when we do the beta/stable release we should publish the newest
extension version in Chrome Web Store"; stable only). The class: every path that makes a release stable goes through tools/release-stable.sh, which starts
extension-store-publish.yml; each job that runs it may start a workflow. The publisher itself: desktop/test/tooling/release/webstore-publish.test.js."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
WORKFLOWS = ROOT / '.github' / 'workflows'
CALL = re.compile(r'(?m)^\s+(?:[A-Z0-9_]+=\S+ )*(?:tools/release-stable\.sh |(?:\w+=\$\()?python3 tools/canary_promote\.py )')   # canary_promote.py runs release-stable.sh itself


class StorePublishOnStable(unittest.TestCase):
    def test_release_stable_starts_each_store_publish_after_promoting_and_never_in_a_dry_run(self):
        script = (ROOT / 'tools' / 'release-stable.sh').read_text()
        promote = script.index('--prerelease=false --latest')
        self.assertLess(script.index('DRY_RUN'), promote, 'a dry run ends before it')
        self.assertGreater(script.index(' extension-store-publish.yml "'), promote, 'started (start_store) after the release is stable')
        self.assertNotIn(' msix-store.yml "', script, 'the Microsoft Store is the weekly run (msix-store-weekly.yml), never a promotion (owner, 7 Nov 2026)')

    def test_a_store_publish_that_did_not_start_alerts_as_a_failure_not_as_the_stable_announcement(self):
        # Gitar on #3298: under 'stable-promoted' without a level, an owner who switched announcements off or set problems-only never heard it.
        script = (ROOT / 'tools' / 'release-stable.sh').read_text()
        failure = next(line for line in script.splitlines() if 'notify.mjs' in line and 'NOTICE_TITLE="Store publish did not start"' in line)
        self.assertIn('NOTICE_EVENT=release-failed', failure)
        self.assertIn('NOTICE_LEVEL=problem', failure)
        self.assertNotIn('stable-promoted', failure)

    def test_no_switch_sits_between_the_promotion_and_the_store_starts(self):
        # 31 Oct 2026, owner: "We should have this always, even if we go on the hot path". SKIP_E2E, E2E_NO_START, E2E_ALREADY_GREEN and FRESH_E2E only decide the end-to-end gate,
        # which is before the promotion; only DRY_RUN may end the script early, and it does so before the promotion too (tests/tooling/release/test_release_stable_guard.py plays every route).
        script = (ROOT / 'tools' / 'release-stable.sh').read_text()
        after = '\n'.join(line for line in script[script.index('--prerelease=false --latest'):].splitlines() if not line.lstrip().startswith('#'))   # code, not the comment that names the switches
        self.assertRegex(after, r'start_store "Chrome Web Store" extension-store-publish\.yml')
        self.assertNotRegex(after, r'start_store "Microsoft Store"')
        self.assertNotRegex(after, r'SKIP_E2E|E2E_NO_START|E2E_ALREADY_GREEN|FRESH_E2E|DRY_RUN', 'a switch after the promotion could skip a store')

    def test_the_hot_path_promotes_through_release_stable_and_keeps_its_exit_status(self):
        flow = (WORKFLOWS / 'canary-promote.yml').read_text()
        step = flow[flow.index('- name: HOT PATH'):flow.index('- name: End-to-end top-up')]
        self.assertIn('SKIP_E2E=1 tools/release-stable.sh "$FORCE_TAG"', step, 'the hot path is the one promotion script, so it reaches both stores')
        self.assertNotIn('--prerelease=false', step, 'a hand-rolled promotion would skip the store starts')

    def steps_that_promote(self):
        """(workflow, step text, call line, the job's header up to `steps:`) of every step that runs tools/release-stable.sh or the canary's auto-promote (not the --candidate lookups)."""
        found = []
        for path in sorted(WORKFLOWS.glob('*.yml')):
            text = path.read_text()
            for match in CALL.finditer(text):
                if '--candidate' in text[match.start():text.index('\n', match.start())]:
                    continue
                begin = text.rfind('\n      - ', 0, match.start())
                end = text.find('\n      - ', match.end())
                job = [header for header in re.finditer(r'(?m)^  [\w-]+:[ \t]*(?:#.*)?$', text[:begin])][-1].start()
                found.append((path.name, text[begin:end if end != -1 else len(text)], text[match.start():text.index('\n', match.start())], text[job:text.index('    steps:', job)]))
        return found

    def test_no_route_swallows_a_failed_store_start(self):
        # The script now exits 4 after promoting when a store start failed. A caller that ignores the exit status would put the old green run back.
        found = self.steps_that_promote()
        self.assertTrue({name for name, *_ in found} >= {'beta-approve.yml', 'canary-promote.yml', 'desktop.yml'}, f'positive control: {[n for n, *_ in found]}')
        for name, step, line, _ in found:
            with self.subTest(workflow=name, line=line.strip()):
                self.assertNotRegex(line, r'\|\|\s*(true|:|echo|exit 0)', 'the exit status of the promotion is kept')
                self.assertNotIn('continue-on-error', step)

    def test_every_route_that_promotes_can_send_the_alert(self):
        # release-stable.sh sends one Telegram alert (desktop/e2e/ci-alert.mjs send) when a store start fails; it needs the bot's token and chat from the calling step or its job.
        # A job with an artifact secret list (E2E_ARTIFACT_SECRET_NAMES, tests/tooling/ci/test_e2e_artifact_secrets.py) keeps them at job level and lists them: the first push put them in the step and that test went red.
        for name, step, line, head in self.steps_that_promote():
            if name == 'promote-dry-run.yml':
                continue   # the dry run stops before the promotion and starts no store
            with self.subTest(workflow=name, line=line.strip()):
                for secret in ('CI_ALERTS_TELEGRAM_BOT_TOKEN', 'CI_ALERTS_TELEGRAM_CHAT_ID'):
                    self.assertIn(f'{secret}: ${{{{ secrets.{secret} }}}}', step + head)
                    if 'E2E_ARTIFACT_SECRET_NAMES' in head:
                        self.assertRegex(head, rf'(?m)^        {secret}$', 'listed for the artifact secret scan')

    def test_every_job_that_promotes_may_start_a_workflow(self):
        callers = {}
        for path in sorted(WORKFLOWS.glob('*.yml')):
            text = path.read_text()
            for match in CALL.finditer(text):
                before = text[:match.start()]
                callers.setdefault(path.name, []).append(before[before.rindex('permissions:'):])
        self.assertGreaterEqual(len(callers), 3, f'positive control: {sorted(callers)}')
        for name, blocks in callers.items():
            for perms in blocks:
                with self.subTest(workflow=name):
                    self.assertIn('actions: write', perms, f'{name}: the job running release-stable.sh needs actions: write to start the store publish')

    def test_only_a_stable_tag_publishes_and_the_pr_only_reads(self):
        flow = (WORKFLOWS / 'extension-store-publish.yml').read_text()
        publish = flow[flow.index('\n  publish:'):]
        check = flow[flow.index('\n  check:'):flow.index('\n  publish:')]
        self.assertIn("if: inputs.tag != ''", publish)
        self.assertIn('isPrerelease', publish, 'refuses a beta tag')
        self.assertIn('webstore-publish.mjs publish', publish)
        self.assertNotIn('webstore-publish.mjs publish', check)
        self.assertNotIn('secrets.', flow[:flow.index('\n  alert:')], 'keyless: GitHub OIDC to Google, no stored key')
        self.assertEqual(set(re.findall(r'secrets\.(\w+)', flow)), {'CI_ALERTS_TELEGRAM_BOT_TOKEN', 'CI_ALERTS_TELEGRAM_CHAT_ID', 'SELFHEAL_PUBLISH_KEY'}, 'only the failure alert holds secrets: the alerts bot and the key to the owner\'s switchboard (nt 3/4c)')


class MicrosoftStoreOnStable(unittest.TestCase):
    FLOW = (WORKFLOWS / 'msix-store.yml').read_text()

    def job(self, name):
        return self.FLOW[self.FLOW.index(f'\n  {name}:'):]

    def test_the_package_is_built_from_the_stable_tag_and_a_beta_is_refused(self):
        build = self.FLOW[self.FLOW.index('\n  msix:'):self.FLOW.index('\n  submit:')]
        self.assertIn('ref: ${{ inputs.tag', build, 'the app exactly as that release ships it')
        self.assertIn('isPrerelease', build, 'betas never go to the Store (owner, 26 Oct 2026: stable only)')

    def test_submit_runs_only_for_a_release_and_waits_for_the_owners_credentials(self):
        submit = self.job('submit')
        self.assertIn("if: inputs.tag != ''", submit)
        self.assertRegex(submit, r'MS_STORE_CLIENT_SECRET[^\n]*\n(?:.*\n)*?.*not connected', 'without the Entra app it says so and ends green')
        self.assertIn('msstore publish', submit)
        self.assertIn('--appId 9NW1JJ7Z90MP', submit)

    def test_a_version_still_in_review_waits_for_the_next_release(self):
        # A Store update is certified in hours to days; a nightly stable can come first. publish would fail on the submission in flight.
        submit = self.job('submit')
        self.assertIn('msstore submission status 9NW1JJ7Z90MP', submit)
        for state in ('CommitStarted', 'PreProcessing', 'Certification', 'Release', 'Publishing'):
            self.assertIn(state, submit)

    def test_sign_in_runs_where_msstore_can_keep_its_secret_and_prints_why_it_failed(self):
        # 26 Oct 2026, 0.8.41: "Sign in to Partner Center" ended in "Ops, something doesn't seem to be right!" on ubuntu-24.04. The token was fine:
        # msstore reconfigure then stores the client secret in the OS keyring (libsecret on Linux, none unlocked on a runner) and that write failed.
        # The reason went to > /dev/null. Microsoft's own example runs it on windows-latest (Credential Manager).
        submit = self.job('submit')
        self.assertRegex(submit, r'runs-on: windows-', 'msstore keeps its secret in the OS keyring; a Linux runner has none unlocked')
        self.assertRegex(submit, r'defaults:\s*\n\s*run:\s*\n\s*shell: bash', 'the steps are bash; Windows runs pwsh by default')
        signin = next(line for line in submit.splitlines() if 'run: msstore reconfigure' in line)
        self.assertNotIn('/dev/null', signin, 'a failed sign-in prints its reason (GitHub masks the secrets)')
        self.assertIn('--verbose', signin, 'without it msstore hides the exception behind "Ops"')

    def test_publish_gets_an_msix_path_it_accepts(self):
        # 0.8.41's second try: "Unrecognized command or argument '--inputFile'". msstore publish takes the package path as its argument and only
        # .msix/.msixbundle/.msixupload (exact case); the build makes .appx, the same format under the old name, so the step copies it to .msix.
        submit = self.job('submit')
        publish = next(line for line in submit.splitlines() if 'msstore publish' in line and not line.strip().startswith('#'))
        self.assertNotIn('--inputFile', publish, 'not an msstore option')
        self.assertRegex(publish, r'msstore publish "\$msix"', 'the .msix file is the argument')
        self.assertRegex(submit, r'msix="\$\{file%\.appx\}\.msix"', 'msstore refuses an .appx: copy it to .msix')

    def test_the_package_targets_a_windows_the_store_accepts_as_msix(self):
        # 0.8.41's third try: "You cannot upload msix/msixbundle/msixupload packages that targets Windows MinVersion <= 10.0.17134.0";
        # electron-builder's x64 default is 10.0.14316.0.
        build = self.FLOW[self.FLOW.index('\n  msix:'):self.FLOW.index('\n  submit:')]
        found = re.search(r'-c\.appx\.minVersion=10\.0\.(\d+)\.0', build)
        self.assertTrue(found, 'set appx.minVersion: the default is below the Store floor for .msix')
        self.assertGreater(int(found.group(1)), 17134)

    def test_the_credentials_are_only_secrets_never_echoed(self):
        self.assertNotRegex(self.FLOW, r'echo[^\n]*\$\{\{ *secrets\.')
        self.assertNotRegex(self.FLOW, r'echo[^\n]*\$MS_STORE_CLIENT_SECRET')



class StorePublishFailureReachesTheOwner(unittest.TestCase):
    """Owner, 2 Nov 2026: "I didn't get a telegram notification about that failure" … "so it was silent to me". Run 41463002482 (0.8.86, Chrome Web Store) failed after it
    started; only a refused start alerted. The class: every store workflow a promotion starts sends one message with its run when it fails."""
    # watch: the daily check that resubmits once or says the store is behind (owner, 18 Dec 2026, via coordinator 27; tools/webstore-watch.mjs): its failure and its "behind" verdict reach the owner too.
    STORES = {'extension-store-publish.yml': ('Chrome Web Store', {'publish', 'watch'})}
    WHEN = {'extension-store-publish.yml': "if: ${{ !cancelled() && ((failure() && (inputs.tag != '' || inputs.watch)) || needs.watch.outputs.act == 'alert') }}"}
    WEEKLY = {'msix-store.yml': ('Microsoft Store', {'msix', 'submit'})}   # started by msix-store-weekly.yml since 7 Nov 2026, not by release-stable.sh

    def test_every_store_workflow_tells_the_owner_when_its_publish_fails(self):
        script = (ROOT / 'tools' / 'release-stable.sh').read_text()
        started = set(re.findall(r'start_store "[^"]+" ([\w-]+\.yml)', script))
        self.assertEqual(started, set(self.STORES), 'positive control: the stores release-stable.sh starts are the ones checked here')
        for name, (store, jobs) in {**self.STORES, **self.WEEKLY}.items():
            flow = (WORKFLOWS / name).read_text()
            with self.subTest(workflow=name):
                alert = flow[flow.index('\n  alert:'):]
                needs = set(re.search(r'needs: \[([^\]]+)\]', alert).group(1).replace(' ', '').split(','))
                self.assertEqual(needs, jobs, 'it waits for every job that publishes, so a failure in any of them reaches it')
                self.assertIn(self.WHEN.get(name, "if: ${{ failure() && inputs.tag != '' }}"), alert, 'only a real publish (a tag) or the daily watch, never the PR check')
                self.assertIn('node desktop/e2e/store-alert.mjs', alert, 'the one alert path: the shared notice shape (lib/notice.mjs), not a plain string')
                self.assertIn('actions/runs/${{ github.run_id }}', alert, 'the message links the run')
                self.assertIn(store, (ROOT / 'desktop/e2e/lib/store-notices.mjs').read_text())
                for secret in ('CI_ALERTS_TELEGRAM_BOT_TOKEN', 'CI_ALERTS_TELEGRAM_CHAT_ID'):
                    self.assertIn(f'{secret}: ${{{{ secrets.{secret} }}}}', alert)


class MicrosoftStoreAcceptanceReachesTheOwner(unittest.TestCase):
    """Owner, 5 Nov 2026: "when Microsoft accepts a new release version, I'd like to get a message on telegram". Certification takes hours to days and no job waits that long: the submit job
    leaves a tag, and an hourly check (started by the Worker) tells the owner (it no longer sends the newest stable on: the weekly run does, 7 Nov 2026). Behaviour: desktop/test/tooling/release/msix-store-watch.test.js."""
    SUBMIT = (WORKFLOWS / 'msix-store.yml').read_text()
    WATCH = (WORKFLOWS / 'msix-store-watch.yml').read_text()

    def test_a_good_publish_hands_its_version_to_the_watcher_as_a_tag(self):
        submit = self.SUBMIT[self.SUBMIT.index('\n  submit:'):self.SUBMIT.index('\n  # Why (2 Nov 2026')]
        publish, mark = submit.index('msstore publish "$msix"'), submit.index('msstore-submitted-$VERSION')
        self.assertLess(publish, mark, 'the tag is written after the publish, so a refused publish never leaves one')
        self.assertIn("steps.inflight.outputs.busy != 'true'", submit[publish:], 'a skipped submit (one already in review) leaves no tag')
        self.assertIn('contents: write', submit)

    def test_the_watch_reads_partner_center_only_when_a_version_waits_and_never_submits(self):
        self.assertIn('needs.pending.outputs.version', self.WATCH.split('\n  check:')[1].split('steps:')[0], 'the Windows job runs only for a pending version')
        self.assertNotIn('msstore publish', self.WATCH, 'the watch never submits')
        # Why-changed: the watcher had no actions: write (7 Nov 2026) — owner, 24 Dec 2026: "As soon as the last is accepted … No waiting for Monday.": only its tell job may start the pick, never msix-store.yml.
        jobs = re.split(r'\n  (?=[a-z][a-z-]*:\n)', self.WATCH.split('\njobs:\n')[1])
        self.assertEqual([job.split(':')[0] for job in jobs if 'actions: write' in job.split('steps:')[0]], ['tell'], 'only the tell job may start a workflow')
        self.assertNotRegex(self.WATCH, r'workflow run msix-store\.yml|workflows/msix-store\.yml/dispatches', 'nor starts a submission itself: the pick does')
        self.assertRegex(self.WATCH.split('\n  check:')[1], r'runs-on: windows-', 'msstore keeps its secret in the OS keyring')
        tell = self.WATCH[self.WATCH.index('\n  tell:'):]
        self.assertIn('!inputs.look_only', tell.split('steps:')[0], 'the read-only look never messages, claims or starts anything')
        self.assertIn("verdict == 'unknown'", self.WATCH, 'a status that cannot be read is a red run, not silence')

    def test_a_failing_watch_tells_the_owner_once_per_streak_and_a_green_check_ends_it(self):
        alert = self.WATCH[self.WATCH.index('\n  alert:'):self.WATCH.index('\n  clear:')]
        self.assertIn('failure()', alert)
        self.assertIn('!inputs.look_only', alert)
        self.assertEqual(set(re.search(r'needs: \[([^\]]+)\]', alert).group(1).replace(' ', '').split(',')), {'pending', 'check', 'tell'}, 'a failure in any job reaches it')
        self.assertIn('msix-store-watch.mjs broken', alert)
        self.assertIn('msix-store-watch.mjs recovered', self.WATCH[self.WATCH.index('\n  clear:'):])
        clear = self.WATCH[self.WATCH.index('\n  clear:'):]
        self.assertNotIn('success()', clear.split('steps:')[0].split('# Why')[-1].split('if:')[1], 'success() is false when check/tell were skipped (most hours): the streak would never end')
        self.assertIn('!failure()', clear)
        self.assertRegex(self.SUBMIT, r'for kind in announced followed submitted', 'a re-submit of a version is pending again: all its state tags go')

    def test_the_verdict_message_uses_the_one_alert_path_and_the_hourly_start_is_the_workers(self):
        self.assertIn('CI_ALERTS_TELEGRAM_BOT_TOKEN: ${{ secrets.CI_ALERTS_TELEGRAM_BOT_TOKEN }}', self.WATCH)
        self.assertIn("from '../desktop/e2e/ci-alert.mjs'", (ROOT / 'tools' / 'msix-store-watch.mjs').read_text())
        self.assertIn("workflow: 'msix-store-watch.yml'", (ROOT / 'app-core' / 'src' / 'scheduler.js').read_text(), 'GitHub cron barely fires; the Worker starts it')
        self.assertNotRegex(self.WATCH, r'(?m)^\s+schedule:', 'no GitHub cron: it would double the Worker\'s start')


class AlertSecretsReachReleaseStable(unittest.TestCase):
    """Guard: release - without these links a by-hand gate's "store publish did not start" alert never reaches the owner.
    A called workflow sees only the secrets its caller names (owner via coordinator, 5 Nov 2026: never `secrets: inherit`). The chain: caller `secrets:` -> beta-approve.yml
    `workflow_call.secrets` -> the step's env -> release-stable.sh. Broken at any link, the "store publish did not start" alert has nothing to send with."""
    NAMES = ('CI_ALERTS_TELEGRAM_BOT_TOKEN', 'CI_ALERTS_TELEGRAM_CHAT_ID', 'SELFHEAL_PUBLISH_KEY')   # the third: the owner's Notifications switch (coordinator, 5 Nov 2026)

    def test_each_caller_passes_the_two_named_secrets_and_never_inherits(self):
        for caller in ('e2e.yml', 'e2e-windows.yml'):
            text = (WORKFLOWS / caller).read_text()
            block = text[text.index('uses: ./.github/workflows/beta-approve.yml'):]
            block = block[:block.index('\n\n')]
            with self.subTest(caller=caller):
                self.assertNotIn('inherit', block)
                for name in self.NAMES:
                    self.assertIn(f'{name}: ${{{{ secrets.{name} }}}}', block)

    def test_the_called_workflow_declares_them_and_hands_them_to_the_step_that_runs_the_script(self):
        text = (WORKFLOWS / 'beta-approve.yml').read_text()
        declared = text[text.index('workflow_call:'):text.index('permissions:')]
        step = text[text.index('Release it to this platform'):]
        for name in self.NAMES:
            with self.subTest(name=name):
                self.assertIn(f'{name}:', declared)
                self.assertIn(f'{name}: ${{{{ secrets.{name} }}}}', step)
                self.assertLess(step.index(f'{name}:'), step.index('tools/release-stable.sh'))
        script = (ROOT / 'tools' / 'release-stable.sh').read_text()
        self.assertIn('ci-alert.mjs', script, 'positive control: the script is the alert sender these values are for')


class PromotionByHandRunsInGitHub(unittest.TestCase):
    """Owner, 2 Nov 2026: "It can be in this workflow" … "we just promote the latest beta". 0.8.86 was promoted from a Mac with no Telegram secrets."""
    FLOW = (WORKFLOWS / 'canary-promote.yml').read_text()

    def test_the_workflow_promotes_the_latest_beta_through_the_one_script_with_the_alert_secrets(self):
        step = self.FLOW[self.FLOW.index('- name: The latest beta to stable'):self.FLOW.index('- name: End-to-end top-up')]
        self.assertIn('promote_latest_beta:', self.FLOW)
        self.assertIn('python3 tools/e2e_gate.py latest-beta "$REPO"', step)
        self.assertIn('tools/release-stable.sh "$tag"', step, 'the same proof and store starts as every route')
        self.assertIn('CI_ALERTS_TELEGRAM_BOT_TOKEN: ${{ secrets.CI_ALERTS_TELEGRAM_BOT_TOKEN }}', step)
        self.assertIn("DRY_RUN: ${{ inputs.dry_run && '1' || '0' }}", step, 'Gitar on #3003: "Only print the decision" (on by default) never promotes')

    def test_the_soak_steps_stay_out_of_a_by_hand_promotion(self):
        for name in ('End-to-end top-up on the candidate', 'Decide (and promote when switched on)', 'A canary that stays unproven for 5 days needs a person'):
            step = self.FLOW[self.FLOW.index(f'- name: {name}'):]
            with self.subTest(step=name):
                self.assertIn("(inputs.force_tag != '' || inputs.promote_latest_beta)", step[:step.index('run:')])

if __name__ == '__main__':
    unittest.main()


class MicrosoftStoreGetsTheNextVersionAfterEachAcceptance(unittest.TestCase):
    """Owner, 7 Nov 2026: "To release less often on Microsoft store"; then 24 Dec 2026: "Let's change to publishing twice a week." and "As soon as the last is accepted: when Microsoft
    accepts a version, the newest stable that is at least one day old is sent automatically. No waiting for Monday." The Worker starts msix-store-weekly.yml on Mondays and Thursdays, and the
    watcher starts it right after an acceptance; it picks the tag (desktop/test/tooling/release/msix-store-weekly.test.js, at most two in 7 days) and starts msix-store.yml, the one submit path.
    Neither a promotion nor the watcher starts msix-store.yml itself."""
    def test_the_weekly_run_starts_msix_store_and_the_worker_starts_the_weekly_run(self):
        weekly = (WORKFLOWS / 'msix-store-weekly.yml').read_text()
        self.assertIn('node tools/msix-store-weekly.mjs', weekly)
        self.assertIn('actions: write', weekly, 'it starts msix-store.yml')
        self.assertIn("actions/workflows/msix-store.yml/dispatches", (ROOT / 'tools' / 'msix-store-weekly.mjs').read_text())
        self.assertIn("workflow: 'msix-store-weekly.yml'", (ROOT / 'app-core' / 'src' / 'scheduler.js').read_text(), 'GitHub cron barely fires; the Worker starts it')
        self.assertNotIn('schedule:', weekly, 'the Worker and the watcher start it, never GitHub cron')

    def test_the_watcher_starts_the_pick_only_after_an_acceptance_it_just_told(self):
        watch = (WORKFLOWS / 'msix-store-watch.yml').read_text()
        start = watch.index('gh workflow run msix-store-weekly.yml')
        step = watch[watch.rindex('- name:', 0, start):start]
        self.assertIn("steps.tell.outputs.pick == '1'", step, 'only after the tool told a new acceptance (a refusal starts nothing)')
        self.assertIn("steps.next.outputs.next_why == 'sent'", step, 'only when the pick found something to send')

    def test_nothing_else_starts_a_store_submission(self):
        for path in (*WORKFLOWS.glob('*.yml'), ROOT / 'tools' / 'release-stable.sh', ROOT / 'tools' / 'msix-store-watch.mjs'):
            if path.name in ('msix-store.yml', 'msix-store-weekly.yml'):
                continue
            code = '\n'.join(line for line in path.read_text().splitlines() if not line.lstrip().startswith(('#', '//')) and 'by hand' not in line.lower() and 'once ' not in line.lower())   # code, not the hand-start hints told to the owner
            self.assertNotRegex(code, r'workflow run msix-store\.yml|workflows/msix-store\.yml/dispatches|start_store "Microsoft', f'{path.name} starts a Store submission')

    def test_the_promotion_records_the_date_the_weekly_pick_reads(self):
        # Code review of the weekly Store PR: published_at is the beta's, so "stable for a day" needs the promotion's own date (annotated tag stable-promoted-X.Y.Z).
        script = (ROOT / 'tools' / 'release-stable.sh').read_text()
        picker = (ROOT / 'tools' / 'msix-store-weekly.mjs').read_text()
        self.assertGreater(script.index('stable-promoted-'), script.index('--prerelease=false --latest'), 'recorded after the release is stable')
        self.assertIn('git/ref/tags/stable-promoted-${stable.version}', picker, 'the pick reads the tag the promotion writes')
        self.assertIn('refs/tags/stable-promoted-${tag#desktop-v}', script)
        self.assertRegex(script, r'promotion date not recorded', 'a tag that cannot be written never undoes the promotion')
