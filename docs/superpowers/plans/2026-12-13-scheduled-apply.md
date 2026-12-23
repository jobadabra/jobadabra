# Scheduled apply (sa): Ready to send and Apply for me

> **Verdict:** both "Coming soon" rows of Settings → Automation → Schedules become real, on this computer while the app is open. Always on is not required; running with the computer off comes last.

Owner, 13 Dec 2026: "start a new opus session that will enable/finish these features" · "and will send also notifications" · on running without Always on: "yes" · "Once Always on is enabled... show a popup to ask the user confirm all the settings that got available after this step.. Which would be notifications and automations schedule and so on" · "Apply for me … should go only for jobs that has apply readiness as 100% (no captcha... no user input needed)... There should be another automation that prepares the pool".

## Design
| Step of one run | What it does | Owner in code |
|---|---|---|
| 1. Pool | best Strong matches (70+) not tried yet, each through Apply readiness: its kit, then one read of its form that fills nothing. At most 8 new checks a run; a stored check is reused | `lib/scheduled-apply.js` pool, `lib/apply-readiness.js` |
| 2. Apply for me | only fully ready forms (`modeOfRead` = `auto`): no captcha, sign-in or account, every required question answered from saved details | the Apply button's path (`applyBatch`), mode `auto` |
| 3. Ready to send | forms that need the person; also the fully ready ones while Apply for me is off. Fills, never submits | the same path, mode `fill` |

- Checking and Ready to send are two things: a check reads a form and fills nothing; Ready to send fills it and holds it for the person. The check is a step of every run, not a row of its own.
- Tailored CV and letter for every job (owner, 13 Dec 2026: "First, we tailor CV and we check apply readiness… Then we're actually sending the ones that are fullly prepared"): the form check first, then the CV and letter, so AI is spent only on a job a run can take. Between the runs the app keeps up to 3 jobs prepared for the next one (Apply for me first when both are on); what is missing is made at the run. At most 8 checks and 4 tailorings for one time of a schedule, made ahead or not. A failed tailoring leaves the job for a later run; when nothing could be sent for it, one notice a day says so. Our servers get only jobs already tailored here; the run's report says how many still wait for their tailored CV (owner, 14 Dec 2026: "Yes, open the PR (Recommended)"). When all of them wait, our servers get no run and this computer does it, if it is back the same day.
- Times: Off, once (09:00) or twice a day (09:00, 17:00). 3 jobs a run. Ready to send keeps at most 3 forms waiting. A missed time of today gives one run when the app opens.
- Ready to send is On for everyone (09:00 and 17:00), installs that already exist included; Apply for me is Off (owner, 13 Dec 2026, through the coordinator). A fresh install reads it in one line at the end of setup; an existing one gets one notice after the update: what it does, that it never submits, and the switch that turns it off. No run starts before that line or notice was shown. `settings.readyToldAt` holds when it was shown (7/10). Apply for me needs Full automation on and confirmed in Settings, read again at every run. Never LinkedIn. The Submit gate is unchanged, so a captcha that shows up only later still stops the job.
- State: `settings.schedule.{ready,apply}` (times a day) and `settings.scheduledApply` (`since` per row, `taken`, `unread`, `later` = checks that failed last run, tried again after the others), written only by `lib/scheduled-apply.js`.
- Report: one per run (the rule of #4617: one path per event): forms filled, how many jobs can be applied automatically, how many need the person's answers, with one action to where they answer. Nothing when the result did not change.
- Jobs list: a badge on jobs whose stored check is fully ready, by the same test Apply for me uses.
- One flow, one place (owner, 13 Dec 2026, "I approve" on the flow page https://claude.ai/artifact/3oCDijRvJUB4ythRMqv1L2; "put it as a new tab in the Applying screen"): Applying → Ready to send, with three groups: ready to submit, can be applied automatically, needs you first. Submit stays on the form. The notice, Recent activity, "Check apply readiness" and the command palette all open it; the old Actions card's code goes.
- A form is checked while filled forms wait for the person, never beside one being filled or sent (`canRead`, `lib/background-apply-controller.js`).

## Progress
- [x] 1/10 The scheduled run: pool, limits, times; nothing in the app turns it on yet (proof: desktop/test/guards/safety/scheduled-apply.test.js)
- [x] 2/10 One shared check step, also while filled forms wait (proof: desktop/test/unit/main/triage-read-controller.test.js)
- [x] 3/10 The old Actions "Ready to send" card's code removed (nothing shows it since #4521) (proof: desktop/test/unit/ready-fill/ready-site.test.js)
- [x] 4/10 Jobs list: own words for "fully ready"; its filter left out (proof: desktop/test/unit/renderer/apply-triage-pick.test.js)
- [x] 5/10 Applying → Ready to send, the tab with the three groups (proof: desktop/integration/app/screen-ready-tab.test.js)
- [x] 6/10 One report per run, with its Recent activity row (proof: desktop/test/unit/main/scheduled-report.test.js)
- [x] 7/10 Both rows live with their start states and notice, the CLAUDE.md safety line, practice app proof (proof: desktop/integration/app/screen-schedule-apply.test.js)
- [x] 8/10 The popup after Always on is enabled (proof: desktop/integration/app/screen-always-on-confirm.test.js)
- [x] 9/10 Site: the cloud fill opens beyond the owner's install, with limits (proof: none: the code and its tests are in the private jobadabra-web, merged there as #720)
- [x] 10/10 The computer hands its next run to the cloud when it leaves (proof: desktop/test/guards/safety/cloud-runs.test.js)

## The first real test with the computer off
Owner, 13 Dec 2026, through the coordinator: "Test copy, then one install"; paid test servers for these runs only, at most $4 in total. A made-up person, a made-up CV and our own catching form; no employer and no mail. The coordinator starts every step that deploys or costs.

| | Stage A: the test copy of the site | Stage B: the real site |
|---|---|---|
| Open | deploy the staging runner, then the staging site; workflow `ready-test.yml` (jobadabra-web): target staging, action open | the same workflow: target production, action open, `usd` = 4 less what stage A cost |
| Person | `npm run practice:cloud -- staging new` | `npm run practice:cloud -- real new` (another made-up person) |
| Close | action close, before stage B opens | action close, the same day |

The id of the made-up person's app is written to `install-id.txt` in its temp folder and goes from there into the GitHub secret `READY_TEST_INSTALL`; never into a commit, a PR or a chat.

Each run, in this order:
1. In the app: Always on with the made-up e-mail, Schedules on, the yes to running on our servers; the jobs' forms checked (a job can be handed over only after its check).
2. Quit the app before a scheduled time. The run starts on our servers at that time.
3. `npm run practice:cloud -- <staging|real> caught`: the Submits per job and **the counted real cost so far**. Write both in the table below after every run. A job pressed twice makes it fail in words: stop the test.
4. Open the app again: the result comes back, with one report and one Recent activity row.

**The stop at $4 over all runs:** the site refuses a run when what was spent, plus what open runs may still cost, plus one run's cap ($1) would pass the limit; the limit can be lowered, never raised. Each site counts its own runs, so stage B opens with what stage A left. The counted cost is AI only; container minutes come from the Cloudflare bill and are added by hand. Counted and billed together at $4: stop, also when the site would still allow a run.

| Run | Stage | What | Submits caught | Counted cost | Total so far |
|---|---|---|---|---|---|
| 1 | A | Ready to send: fills, never submits (3 forms filled in 1 min 51 s, app closed; one report row after the app opened; staging `ready_batches` run `2026-12-13T17:01`, `fill_at` to `finished_at`) | 0 (must be 0) | $0.0027 (its `cost_micro` 2680) | $0.0027 |
| 2, first try | A | Apply for me, app closed: 3 forms filled, none sent, because an AI answer to an optional question stopped the send (fixed in #4710) | 0 (must be 1 a job): failed | $0.0033 | $0.0060 |
| 2 | A | Apply for me with that fix, app closed (run `2026-12-14T09:03`): all 3 Applied in the app, one notice | 1 a job, 3 jobs | $0.0038 | $0.0098 |
| 3 | A | the app opened again 8 s after the first Submit (run `2026-12-14T09:04`): the server finished, the app collected all 3 | 1 a job, 3 jobs | $0.0038 | $0.0136 |
| 4 | B | Ready to send, app closed (run `2026-12-13T17:00`; first handed over, taken back and handed over again): 3 forms under "Ready to submit", one notice | 0 | $0.0026 | $0.0162 |
| 5 | B | Apply for me, app closed (run `2026-12-13T17:00`): all 3 Applied in the app, one notice | 1 a job, 3 jobs | $0.0039 | $0.0201 |

Server minutes (Cloudflare's usage figures at its list prices, not its bill): about $0.013 for all runs. Both sites are closed again and the made-up person's rows are gone.

What holds it (`desktop/lib/cloud-test.js`, guard `desktop/test/guards/safety/cloud-test.test.js`): the flag counts only in a run from source in test mode, on its own temp folder, with secrets in a file and never the Keychain, and with a hidden browser that reaches no host but that one site and this computer (the extension asks the app there for its next form). Every call that names jobs is looked at again right before it leaves: any job that is not our form is refused. The site refuses the same on its side, and lets in no install but the named one.

### Left from the live check of 14 Dec 2026
- [x] A cancelled application that had been handed to the person (a bot check, an unsure fill) cannot be applied to again: `background-apply-store.js` `manual` keeps the old reason when `manualOverride` is already set, so "cancelled" is never saved and the job stays "already has an application session".
- [x] The "needs Jobadabra's browser" pop-up stayed open after the browser was ready: nothing closed it (`renderer/pages/schedule-needs-browser.js`).
- [x] A cancelled job went back to Kit ready, so Apply for me could take it: both schedules leave it out now (`skipCancelled`).
- [x] A form that drew late was filled, but its run had already ended as "no form": the app was told while the extension still watched the page (`extension/fill-flow-steps.js` leavePage).
- [x] Compared the check with a real fill on two forms with menus, by hand in the twin ([live-test.md](../../live-test.md)), one look each, no rate claimed. Replayed by `triage-look.test.js`, `triage-match.test.js` and `journeys-checked-jobs.js`.
- [x] The app's own handler dropped which questions are menus (`desktop/lib/apply-handlers.js` askedOf), so a form with an unanswered consent menu still read as automatic.
- [ ] Still open: a question that can reject the person (where they live, a visa) is never typed on a guess, so a form the check calls automatic can still be handed over. Nothing wrong is sent. Measured on 178 recordings of 42 sites (Oct 2026, our made-up person, jobs from many countries, so likely too high for real use): 21 of 42 forms require such a question; of the 20 forms with no other stop, 8 (40%) are handed over only because of one. No change decided yet.
- [x] A job the app marked Applied by itself stayed in the window's list, so Ready to send still offered it with Apply (found by run 2): `markApplied` tells the window now.
- [x] With Always on off, a quit from outside the app (the Dock, a logout) closed the window and left the app running: `ready-auto.js` asked to quit again before Electron had dropped the first quit.
- [x] "Turn off and delete" showed nothing while it worked (10 s or more): it has the buttons' own spinner now.

## Progress since 22 December 2026
- [x] The 24-hour held-form trial passed: ended by time after 143 checks, the form unchanged, 0 presses, $1.04 counted of $4. (proof: none: measured on the live server on 22 December; its rows were removed after the trial)
- [x] Runs on our servers open for the owner's install only (owner, 23 December: "Only me first"); the question about sending applications comes at the next start for an install that already has Always on (proof: desktop/integration/app/screen-cloud-consent-at-start.test.js; the server side is jobadabra-web #800).
- [ ] The owner's first real run.
- [ ] **Before the general switch (`READY_CLOUD` or `READY_AUTO`) is turned on for anyone else:** rewrite the sentences of `/privacy` and `/faq` that are not true of server runs ("your CV file is stored only on your computer", "Nothing is ever submitted for you", "being tested; not offered yet"). This is a condition of flipping the switch.
