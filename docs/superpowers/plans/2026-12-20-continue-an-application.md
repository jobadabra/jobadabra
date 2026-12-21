# Continue an application from where it was

**Goal** (owner, 20 Dec 2026, via coordinator 27): "we should avoid resetting the session or doing the same work twice … We should only continue from that state if possible."

An application that was interrupted goes on from its kept state: same session, mode, answers, edits, files and boxes. No second tailoring or form check, and no AI call for what is kept. Two things still run again on a reopened page: the check just before Submit, and the walk through a form's steps.

## Progress
- [x] 1/3 A reopened form keeps the files the person chose, their boxes and the open questions (#4984) (proof: desktop/test/unit/main/kept-forms-questions.test.js @d5b50a11)
- [x] 2/3 Unfinished Background and Full automation jobs continue after a quit, an update or a crash (owner, 19 Dec 2026: "Yes, always continue (Recommended)"), and a form stopped at a CAPTCHA keeps its answers and opens again only when the person presses "Fill it again" (proof: desktop/test/guards/safety/always-continue.test.js)
- [ ] 3/3 "Open in my browser" and "Reopen form" keep the same session and bring every step's answers; answers given while the page is gone go straight in

"Fill it again" goes on with the kept answers in #4977, a PR of its own (`desktop/lib/continue-application.js`); 2/3 and 3/3 build on that step.

## Test for every way back
Stop at about 70%, continue, then count: no AI call for a kept field, no tailoring, the same questions left, and progress that never shows less than before.
