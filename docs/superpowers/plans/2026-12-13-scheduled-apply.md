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
- Times: Off, once (09:00) or twice a day (09:00, 17:00). 3 jobs a run. Ready to send keeps at most 3 forms waiting. A missed time of today gives one run when the app opens.
- Ready to send is On for everyone (09:00 and 17:00), installs that already exist included; Apply for me is Off (owner, 13 Dec 2026, through the coordinator). A fresh install reads it in one line at the end of setup; an existing one gets one notice after the update: what it does, that it never submits, and the switch that turns it off. No run starts before that line or notice was shown. PR 1 ships both Off: the default changes with the rows (5/8). Apply for me needs Full automation on and confirmed in Settings, read again at every run. Never LinkedIn. The Submit gate is unchanged, so a captcha that shows up only later still stops the job.
- State: `settings.schedule.{ready,apply}` (times a day) and `settings.scheduledApply` (`since` per row, `taken`, `unread`, `later` = checks that failed last run, tried again after the others), written only by `lib/scheduled-apply.js`.
- Report: one per run (the rule of #4617: one path per event): forms filled, how many jobs can be applied automatically, how many need the person's answers, with one action to where they answer. Nothing when the result did not change.
- Jobs list: a badge on jobs whose stored check is fully ready, by the same test Apply for me uses.
- Known limit until 2/8: the hidden browser reads no form while an application is open in it, so with forms waiting a run uses stored checks only.

## Progress
- [x] 1/8 The scheduled run: pool, limits, times; nothing in the app turns it on yet (proof: desktop/test/guards/safety/scheduled-apply.test.js)
- [ ] 2/8 Checks can run while finished forms wait in the hidden browser
- [ ] 3/8 Jobs list: the "fully ready" badge, and its filter if cheap
- [ ] 4/8 One report per run: macOS or pop-up, Telegram, e-mail
- [ ] 5/8 Both rows live with their start states, the CLAUDE.md safety line, practice app proof
- [ ] 6/8 The popup after Always on is enabled
- [ ] 7/8 Site: the cloud fill opens beyond the owner's install, with limits
- [ ] 8/8 The computer hands its next run to the cloud when it leaves
