# The Applying drawer: one place and one button for each open item

Owner, 23 Dec 2026, on the drawings, via coordinator 27: "Yes, build it (Recommended)"; for the answers before Send: "Keep them open (Recommended)"; on the built drawer: "Yes, ship it (Recommended)".

## The rules
1. Each open item is one row with one button. The footer is Send, grey with its reason until nothing is left. The Submit gate does not change.
2. What only the page can take, or refused once, has "Finish in live preview". It always opens the live view; when the field was not found it says so.
3. A site check opens the live view by itself, once. Jobadabra shows the check; the person solves it.
4. "N filled" folds what is done. In Ready to send the answers stay open to read.
5. Every number about one form comes from one count (`oneCount`).
6. A legal statement is tickable in the drawer only when its whole text is there.

## Progress
- [x] 1/2 The drawer: one place and one button for each open item (#5273) (proof: desktop/test/unit/renderer/one-place.test.js)
- [x] 2/2 The page: the live view goes to the exact place (a field without a name or with a twin, the cover letter's box through its marks), and our own panel is hidden only while the live view shows the form (proof: desktop/integration/extension/check-shown.test.mjs)

## Not in this plan
A statement cut before its end (A231). (A232, one real form's two legal ticks offered only on the page, came into 2/2, with the list's own "Other" and choices: A243, A244.)
