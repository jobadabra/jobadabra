# Saved facts fill more of a form (2 PRs)

Owner, 23 Dec 2026: residence and relocation knockouts are filled when a saved fact gives the answer and a second AI reading agrees (never a guess); office days and compliance declarations are asked once, saved and reused.

| PR | What |
|---|---|
| 1 | A suggested home or relocation answer is typed when a saved line backs it; "citizen of one of these?" is read from the saved nationality; the log says why a drawer answer is not kept |
| 2 | Office days (how many, which cities) and each declaration (kind, answer, date) get their own saved facts: saved by the person's own confirming press, visible and changeable in Profile, showing where used. A question that differs in a way that matters is still asked. Terms, truthfulness and arbitration ticks are never part of it |

## Progress
- [x] PR 1 (#5268) (proof: app-core/test/knockout-check.test.js @e8b6745c)
- [x] PR 2 (proof: desktop/test/journeys-declared-once.js)
