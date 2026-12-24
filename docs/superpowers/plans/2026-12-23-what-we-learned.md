# What we learned: know the answer, or ask once

Owner, 23 Dec 2026: "ask the user only when we need his input"; after a few tens of applications "we should already know how to fill almost 100% of the forms".

For each field, in order: 1. stated by the person: fill. 2. follows from what they stated: the AI concludes, a second reading checks. 3. a preference with no fact at stake: the AI fills it, marked as our guess. 4. only then ask, one question per topic, never twice.
Never an invented fact. Private answers stay out. An answer typed for one job stays as typed.

## Progress
- [x] 1/6 (#5295) Count what each form taught, and look in everything saved before asking (proof: desktop/test/unit/main/ask-sources.test.js @a45847e9)
- [x] 2/6 (#5299) The screen: the right button, no file rows, no stray text (proof: desktop/test/unit/renderer/answers-layout.test.js @de0d910)
- [x] 3/6 Preferences filled as our own guess; a sure guess with no saved fact is asked once more (proof: app-core/test/open-choice.test.js)
- [x] 4/6 (#5306) One check before every write: no duplicate, overlapping or confusing record; an answer nobody could judge waits with its words kept (proof: desktop/test/unit/main/learn-later.test.js)
- [x] (#5320) The write step: typed words become general knowledge, what is not clear becomes one question, clear evidence is not saved again (proof: desktop/test/unit/main/knowledge-write.test.js)
- [x] What the person sees of it: "Saved for next time" under a drawer answer, one toast a batch (proof: desktop/test/unit/renderer/saved-line.test.js, desktop/test/unit/main/learned-told.test.js)
- [x] 5/6 Two tabs: What we learned shows what to check first, then each answer with the form it came from and the exact words behind it; what is no learning is folded, never hidden. Your details stays as it is; owner, 24 Dec 2026: "Yes, ship it" (proof: desktop/test/unit/renderer/learned-rows.test.js, desktop/test/unit/renderer/answers-layout.test.js)
- [ ] After it: the clean-up list of the answers saved in the wrong place, line by line, seen by the owner before anything changes
- [ ] 6/6 The questions list, with that screen: optional fields, "it depends", skip for good; an answer reaches the open forms waiting on it
- [ ] After the count of past applications, with its price: the 51 reusable old questions with no linked answer. The AI step needs the owner's yes

PRs 1 and 2 were titled n/5; the owner's yes to the screen added one.

## Decided by the owner (23 Dec 2026)
- Preferences with no fact at stake: "Yes, fill them in (Recommended)", in Full automation too. Not facts, permits, legal, private, pay, or anything an employer can reject on. In doubt, it is a fact and stays a proposal. A guess enters What we learned as a guess.
- The drawing of one profile screen: "Yes, build it (Recommended)". One tab "About you"; a line with no real number behind it is left out until there is one; storage does not change, no confirmed answer is lost or changed, every feature of both tabs stays, every link to the old tabs leads to the new one.
- Later the same day, replacing the one tab: "Two separate tabs". "Your details" is "generally relevant for any profile"; "What we learned" is "custom specific knowledge the application learns about the candidate through applying".
- What is written, in "How an answer becomes knowledge" below: his words are quoted in the code (`desktop/lib/learnings.js`, `learned-words.js`, `app-core/src/stated-answer.js`).
- Past fills: "Yes, count and price it (Recommended)": read-only, numbers only, nothing to an AI. The AI step is his next decision.

## How 1/5 works
- A question a saved line answers is not asked. The line is named to the next fill (`app-core/src/saved-pointers.js`). A form that still leaves the field empty puts the question to the person.
- Per form: `formCounts(storage, jobUrl)` (`desktop/lib/learning-counts.js`); records held today: `recordsHeld(storage)` (`desktop/lib/learning-day.js`). Numbers only, on this computer; unknown is absent, never 0.
- For each answer only proposed: its kind, and whether the person took it as it was (`offersOf`, `desktop/lib/answer-chain.js`).

## How an answer becomes knowledge
One shared step (`desktop/lib/learnings.js learn`) for what is typed at Submit, typed in the drawer, or waited for the AI. One AI call, as before.
| What happened | What is written |
|---|---|
| Typed, clear | A record in general words; the exact words stay behind it on this computer (`desktop/lib/learned-words.js`) |
| Typed, not clear, or the wording would add something they did not say | One general question, with a suggestion only when their words hold one |
| Typed, against a confirmed record | Both shown, the person picks |
| Typed, about one job, private, a permit or pay owned by Your details | Nothing here; it stays with that application or in its own place |
| The AI's answer, its line found by the code in the CV, the Profile or a confirmed record | Nothing: known already |
| The AI's answer without such a line | One question with the suggested answer, 3 a form at most, 5 shown at once, never again after a dismiss |

The form itself always gets the exact words typed. Records written before this step are left as they are; a list of proposed changes goes to the owner first.
Measured on Haiku with the fixed cases (`desktop/test/fixtures/learnings-cases.json`): 48 of 48 right in two rounds.

## Measured for 3/6 (made-up people and forms, on the Claude plan)
- The preference line: 14 questions, 2 runs, 28 of 28 right. Filled: contact channel, interview language, T-shirt size. Not filled: text messages, talent pool, newsletter, shifts, travel, skills.
- A stronger model for the second reading: not used. Sonnet 5.5 and Opus 5.5 gave the same verdict on 40 questions, 3 runs each; Opus would cost about 60% more per check.
- Filling a suggestion that rests on any saved fact: not built. Of 17 such suggestions in two weeks, 11 were home or relocation (already filled once a second reading agrees) and 4 were permits or work history, which stay out.

## Left, not planned
- Learning ahead of need (asking before a form does).
- Sending the counts: one sender, in the telemetry plan.
