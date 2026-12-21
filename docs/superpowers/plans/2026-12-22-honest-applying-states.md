# Honest states after a Send: the three PRs that replace #5117

Why: the owner's 0.9.85 report (21-22 Dec 2026). #5117 did all of it in one change on an older drawer; it is redone on today's in three parts. "Open employer portal" is left out: it sends the person to their own browser.

## Progress
- [ ] 1/3 A Send with no result has one place, Needs you, with no Send or Fill (page panel too); a drawer on a sent job stays on it (A103, A106)
- [x] 2/3 "Check later" keeps the state; the tabs work from the keyboard (proof: desktop/integration/app/screen-applying-tabs.test.js)
- [ ] 3/3 A ready form that gains a required question goes back to Needs you
