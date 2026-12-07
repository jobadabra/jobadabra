# Hide the Actions screen; every action next to what it produces

Owner, 4 Dec 2026: "I basically want to hide/remove the Actions menu item and screen.. Because that is confusing for the user ... we don't want to remove any functionality built, we should just hide/disable or even better, move in another place ... The Actions -> Runs tab or Recent Runs will go to Reports, on a separate tab".
Decisions (asked via AskUserQuestion, 4 Dec 2026): the tab is "Run history"; Ready to send hidden with its Focus line, code kept, a Work board draft so it is not forgotten; "Build list selection now" for Tailor; the two "More" tasks in a ▾ menu beside Find jobs, or shown only when they matter (after a Find jobs run that met blocked sites).

## Where each Actions card and button goes

| On Actions today | New home | ⌘K |
|---|---|---|
| Find jobs (Run) | Jobs → Find jobs (already there) | Find jobs |
| Tailor CV + cover letter for top N | One job: drawer → Documents → Tailor (already there). Several: select jobs in the list → "Tailor for selected" (3/4) | Tailor for selected / top matches |
| Check Gmail & Calendar | Focus → Up next → "Check now" (2/4) | Check Gmail & Calendar |
| "N questions for you" after a Gmail check | Focus → Needs you (already there: pendingMailQuestions) | — |
| Find jobs using your browser (More) | Jobs → ▾ beside Find jobs (2/4); the after-run offer stays (browser-offer.js) | Find jobs using your browser |
| Read this board (More) | Jobs → ▾ beside Find jobs (2/4) | Read this board |
| Ready to send (Fill tonight / Fill now) | Hidden, code kept; Settings → Automation "Coming soon"; Work board draft | — |
| Run banner, queued + last result banners | Recent activity drawer (already where ⌘K/Focus starts go) | Current run |
| Recent runs, Runs tab, Upcoming runs, filters | Reports → Run history (1/4) | Run history |
| Automation settings link | Run history's "Manage schedule ↗" (already there) | Settings → Automation |
| Telegram line in the header | Settings → Notifications (already there) | — |

## PRs
1/4 Run history into Reports: the run list + panel + Upcoming runs as Reports' last tab; the Jobs status line and the drawer's "all runs" links open it.
2/4 Check now beside Up next; ▾ beside Find jobs with Find jobs using your browser and Read this board.
3/4 Select jobs in the list; Tailor for selected.
4/4 Hide Actions: the sidebar item and the view leave the UI (code kept), Ready to send card and Focus line hidden, every openView('actions') caller and ⌘K entry points to the new home.

## Progress
- [x] 1/4 Run history into Reports, the owner's yes on its side-by-side 4 Dec 2026 (proof: desktop/test/unit/renderer/run-view.test.js)
- [x] 2/4 Check now and the Find jobs ⋯ menu, #4513 (proof: desktop/test/unit/renderer/action-homes.test.js @8042366b)
- [x] 3/4 Select jobs to tailor or apply to, #4517 (proof: desktop/test/unit/main/apply-picked-jobs.test.js @a0c8281e)
- [x] 4/4 Hide Actions, the owner's yes on its side-by-side 8 Dec 2026 (proof: desktop/test/unit/renderer/action-homes.test.js)
