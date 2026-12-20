# Continue an application from where it was

**Goal** (owner, 20 Dec 2026, via coordinator 27): "we should avoid resetting the session or doing the same work twice … We should only continue from that state if possible."

An application that was interrupted goes on from its kept state: same session, mode, answers, edits, files and boxes. No second tailoring or form check, and no AI call for what is kept. Two things still run again on a reopened page: the check just before Submit, and the walk through a form's steps.

## Progress
- [ ] 1/4 A reopened form keeps the files the person chose, their boxes and the open questions
- [ ] 2/4 Unfinished Background and Full automation jobs continue after a quit, an update or a crash (owner, 19 Dec 2026: "Yes, always continue (Recommended)"). Not before 1/4: it must never send another file
- [ ] 3/4 A form stopped at a CAPTCHA, or whose page was lost, reopens with its answers and waits for the person; answers given while the page is gone go straight in
- [ ] 4/4 "Open in my browser" and "Reopen form" keep the same session and bring every step's answers

"Fill it again" goes on with the kept answers in #4977, a PR of its own (`desktop/lib/continue-application.js`); 3/4 and 4/4 build on that step.

## Test for every way back
Stop at about 70%, continue, then count: no AI call for a kept field, no tailoring, the same questions left, and progress that never shows less than before.
