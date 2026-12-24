# Recent activity: the bar, its drawer and Run history (3 PRs)

Owner, 23 Dec 2026: "I want it to be redesigned. The bar, but also the content/drawer of it" · "I want the text here to be more dynamic, more relevant" · "about the drawer the UI it's very ugly" ·
Run history: "It's the same UI. And we should keep this consistent/mirrored". Design approved the same day ("I approve", "start building it").

## Progress
- [x] 1/3 (#5321) The run panel (drawer and Run history) and the list's rows: the result as the title, one frame, one footer with the next step; rows say the result first; 24 h times; a prepared application names its job (proof: desktop/test/unit/renderer/run-next.test.js @5760b4c4)
- [x] 2/3 The bar: 56 px, one story at a time (just happened > running > blocked > latest news until opened, 2 hours at most > today's summary), live counts, one action (proof: desktop/integration/app/screen-bar.test.js)
- [x] 3/3 Apply batches and scheduled Apply runs in the same panel, with the data they need (job names, the record of an ended batch); one outlined button per row (proof: desktop/integration/app/screen-apply-runs.test.js)

## What stays
One shared panel for both places; a run's state logic and every kind's own view; one run in the drawer, never the list; no schedule inside a run; `#sessions-dock` is not touched (its future is 6/6 of `2026-12-17-applying-redesign.md`).
