# 2/3 A held form's answer goes into its open page (A01 + A03)

Owner, 18 Dec 2026, via coordinator 27 ("Only forward"; "we have the session stored/saved and we just finish/continue it"); the 0.9.71 retest, A01 and A03; split approved 19 Dec 2026: "Two PRs: flow, then Jobs (Recommended)".
Plan: 1/3 #4917 (merged) · **2/3 this** · 3/3 the check on Jobs.

## A01: Continue filling writes into the page it holds
Today: Continue filling saves every answer for reuse (`rememberAnswer`), then `fill-again.js` stops the run and fills the whole form again in a new tab.
After, for a form whose page is still held in Jobadabra's browser:
1. Each answer given in the drawer is written into that page's own field by the extension's one-field writer (`__jobadabraFillOne`, the same one `panelFillOne` uses), in the owned tab only (`background-session.mjs` answer, found like `focusField`).
2. The page is judged again by the extension (its own after-fill judge), so the run goes on: Ready to send (the stamp from #4917 keeps it there), the next step, or a new question.
3. The answer is kept for this application only. Saving it for later applications is a separate question asked after (pop-up asks, toast informs).
Only a page that is gone uses fill-again (from the kept copy). Nothing is pressed: no Next, no Submit.

## A03: one validated state for row, badge and drawer
The row, the tab badge and the drawer read one function of the session's state (stage + what it waits on), so "Filling · nothing to do" can't sit beside a drawer saying "Ready: submit" or asking a question.

## Progress
- [x] extension: `answer(session, answers)` on the owned session (fill-one.js, the one-field writer moved from fill-flow.js; owned tab, one frame), and `goOn(session)` (proof: desktop/test/unit/extension/extension-background-session.test.js)
- [x] background-browser.js + controller: `answerHeld(id, answers)` → write each, then judge again; refused for a gone page or a pressed Submit; a Full automation run's question goes on too, with its own stamp, and submits only through store.reserve (owner, 19 Dec 2026: "Yes, carry on (Recommended)"; the journey test desktop/test/journeys-held-answer.js) (proof: desktop/test/guards/safety/held-answer-no-press.test.js)
- [x] IPC + drawer: Continue filling calls it for a held page; a gone page keeps fill-again (proof: desktop/test/unit/renderer/held-answer-press.test.js)
- [x] one-off answer + "Use what you typed for your next applications too?" asked separately (rendered; owner, 19 Dec 2026: "Yes, ship it (Recommended)") (proof: desktop/test/unit/renderer/held-answer-press.test.js)
- [x] A03: one state function for row, badge, drawer; test that plays 9fin's case (proof: desktop/test/unit/renderer/pipeline-stage.test.js)
- [x] tests: journey playing the owner's case (question → answer → same page → Ready to send, no new tab, no re-fill) (proof: desktop/test/journeys-held-answer.js)
