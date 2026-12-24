# One fact, one line in Your details (A307)

Forms ask for one fact in many wordings, and each wording became a line of its own in Availability & compensation. A changed fact left its old answer in the others. The goal: one fact is one line; the other wordings are kept as ways a form may ask for it, and changing the fact changes every answer that comes from it.

Never: a confirmed answer dropped, merged or replaced without asking; an old answer back through a join; a person's data in a test, picture or PR.

## Progress

- [x] 1/4 A changed fact is never typed with its old answer (#5393) (proof: desktop/test/guards/safety/changed-fact-not-sent.test.js @4aacbb00)
- [x] 2/4 A new answer joins the fact it states (`desktop/lib/fact-join.js`, #5411). Another answer: both stay. Only an equal value, told by code and the AI together, adds no line; an amount never takes an empty fact's line (proof: desktop/test/unit/main/answers-stay-apart.test.js)
- [x] 3/4 The card: each fact once, with the other ways forms ask for it, and the choice when two answers disagree; the one not picked is set aside with Undo (proof: desktop/test/unit/main/fact-choice.test.js)
- [ ] 4/4 The lines saved before this: tidied with a copy of the pages first, and Undo
