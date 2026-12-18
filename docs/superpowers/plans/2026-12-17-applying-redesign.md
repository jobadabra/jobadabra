# Applying redesign (ar), 17 Dec 2026

Owner, 17 Dec 2026: "Applying screen is too crowded … We don't want to lose any of the features today. We just want to simplify the UI/UX. To make it easier to use for a new user of the app." Mockup: "Applying screen states", screens 1-7 (8 and 9 are alternatives, not built). Owner: "You can ship in multiple smaller/progressive PRs"; the bottom bar "Next PR, after fa's".

Two steps of uncluttering (owner, via coordinator 27): the list and the details no longer share a screen (a row opens a drawer); then the drawer shows only what matters, the rest under one closed "Details". Nothing is deleted: what the mockup does not show goes behind a fold or a menu.

## PRs
1. [ar] 1/6 Sections (Applying now, Did you submit these?, Just sent) and the session drawer; folds in #4565.
2. [ar] 2/6 The drawer shows only what is left: one status line with a bar, one primary button, the numbered list; the rest under Details, secondary actions in ⋯; a guard on the drawer's visible text.
3. [ar] 3/6 "Did you send this application?" extras: the date, Apply again, Continue filling / Later.
4. [ar] 4/6 The step track (account → form → review).
5. [ar] 5/6 Verification code from Gmail + Copy; Show in Finder for a CV uploaded by hand; the "Confirmation received" pill.
6. [ar] 6/6 Sidebar "Applying now · N need you" instead of the bottom bar (after fa's PR).

## Progress
- [x] 1/6 (#4828) (proof: desktop/integration/app/screen-tour-stops.test.js @86e32f5b)
- [x] 2/6 (proof: desktop/integration/app/screen-session-drawer.test.js)
- [x] 3/6 (proof: desktop/integration/app/screen-session-drawer.test.js)
- [x] 3/6 state 4: Continue filling / Later (owner, 18 Dec 2026: "Build Continue filling", then "Yes, ship it" on the render) (proof: desktop/test/journeys-continue-filling.js)
- [ ] 4/6
- [ ] 5/6
- [ ] 6/6
