# The application journey, as one: plan and finish line

Owner: 27 · Coordinator (owner, 19 Dec 2026, asked "so who is handling these big problems, as whole?" and answered "you own it").
Why: the 0.9.71 retest rated six areas of the journey (Check → Fill → Needs you → Ready to send → Sent) as unreliable, too slow, confusing or not safe enough. Each session was fixing pieces; nobody checked that the whole journey works. 0 applications have been sent.

## Finish line (one test, after merges and nightly)
An automated e2e journey, "finish yesterday's application", on a local practice form (never an employer; Submit only into the practice catcher). The form has a CV, five answers the profile covers and one missing numeric salary. It runs in Background and in Full automation, live and after a restart, with a second job at the same employer to catch answers leaking between jobs:
1. Applying shows the row with the employer, the role, the one question left and one quiet action, "Answer" (outlined, the same for one or several questions; its accessible name carries the question; owner, 19 Dec 2026). The person needs no knowledge of the browser or of the modes.
2. One press: the field is ready to answer at once. The five answers, the CV, manual edits and the application's identity are kept.
3. The amount plus "Use for this job" means one field written, no refill, no saved-answer change and nothing on the second job. The click is acknowledged at once; a slow check shows progress.
4. The drawer, the row and the counts agree without a reload. A missing agreement, check or document still blocks Ready.
5. Send moves Ready → Sending… → Sent on a receipt. With no receipt the job goes to "Verify outcome" with no retry, including after a relaunch.
Where it runs (owner, 19 Dec 2026: "let's avoid adding this to be CI. Let's add it to master CI or scheduled workflows... or manually CI/local jobs"): never a PR check or the beta gate; after merges on main, in the night burn-in and by hand (workflow_dispatch and a local command), on the packaged build with its extension, through the harness only. Plus one visible run on the owner's Mac in an isolated data folder before it is called solved. The time from press to an editable field and to the validated state is measured and kept.

## The six areas and their work
| Area (retest) | Findings | Work | Who |
|---|---|---|---|
| Session restoration | A09, Nebius and Lyceum lost | #4923: a fill cut off by a restart resumes itself; a stall logs its reason | Codex cx1 |
| Completing the last field | A01, A02, A05 | Continue filling writes one field on the held page (ar 2/2); Use settles in place with a time limit; Answer says what it does before it runs | ar, ae |
| Navigation and clarity | A03, A04, A12, 36 questions | row, badge and drawer read one validated state (ar); jobs marked not eligible stay out of Needs you (sa); held words chosen by state (ae, ar); #4921 counts real questions | ar, sa, ae, Codex |
| Submission safety | A06, A07, A08, A11, consent | restored dates and numbers checked once (sa, owner's choice); answers must fit the field's choices (sa); market from the place verdict (sa); a check is never an answer (05/N05, merged); Consent boxes switch (#4918, merged) | sa, Codex |
| Speed and responsiveness | 18.2 s Use; ~9 min to rebuild 7 forms | measured by the finish-line journey; the slowest step named from its trace before any fix | 27 to assign once measured |
| Automation | Ready to send moves only forward; check lives on Jobs | #4917 (ar 1/2), ar 2/2 | ar |

## Progress
- [ ] Finish-line journey written (local practice form, both modes, live + restart)
- [ ] Journey runs after merges on main, nightly and by hand
- [ ] #4917 Ready to send moves only forward
- [ ] ar 2/2 (A01, A03, check lives on Jobs)
- [ ] #4923 restart resume (A09)
- [ ] #4921 real question count
- [ ] ae A02 + A05, A12 words
- [ ] sa A04, A07, A11, A06
- [ ] Speed: slowest step named and fixed
- [ ] Beta passes the journey; the owner's own retest finds the journey finishable
