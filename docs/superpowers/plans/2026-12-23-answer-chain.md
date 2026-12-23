# How each form answer came about

Owner, 23 Dec 2026: "should we store as debugging data the chain of logic how an answer landed. Or how it didn't" · "Why we found a particular answer or we didnd't find any".

## Rules
- The record holds the person's answers, so it stays on their computer: the app's own folder, readable by their account only. Never in Notion, the run record, a log, a report, a backup or an export.
- Passwords, codes, ID, card and bank numbers are recorded with their steps and no value.
- It goes with its job (deleted, dismissed, cancelled, cleared from the list) and after 30 days.
- No extra AI call and no slower fill. A prompt change says its cost first; a paid measurement waits for the owner's yes.
- Nothing about it is sent to us before the owner's yes to the sentence on /privacy.

## Words
- **Corrected:** a field we filled whose value the person changed or cleared before Submit. One per field and application.
- **Held back:** a value we stopped before the page took it, by its fixed reason (`extension/page/fill-theirs.js` holdValues). A number of its own, never added to the first.
- **Filled:** fields we filled; the base of a rate. `chainCounts` (`desktop/lib/answer-chain.js`) gives the three, or null when nothing is known.

## Progress
- [x] 1/4 The record of form answers, and a command that prints one question's chain (#5270) (proof: desktop/test/guards/safety/answer-chain-stays-here.test.js @9430f2dd)
- [x] 2/4 The same for answers written into the application kit: each names its fact and line (a prompt change; measured 23 Dec 2026 on 10 made-up jobs: +$0.0065 a kit at list price, +2 s; owner's yes the same day). The engine takes them off the kit and hands them to this computer's record only (proof: desktop/test/unit/main/kit-origins.test.js)
- [x] 3/4 "Why?" on each answer of a sent application (Application → Submitted): one line, closed until asked; only for exactly the answer this computer filled. Not in Applying yet: the open questions stay short (proof: desktop/test/unit/main/answer-why.test.js)
- [ ] 4/4 Steps, reasons and counts to us, never an answer: after the owner's yes to the privacy sentence
