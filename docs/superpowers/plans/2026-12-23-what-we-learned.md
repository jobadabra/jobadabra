# What we learned: know the answer, or ask once

Owner, 23 Dec 2026: "ask the user only when we need his input"; after a few tens of applications "we should already know how to fill almost 100% of the forms".

For each field, in order: 1. stated by the person: fill. 2. follows from what they stated: the AI concludes, a second reading checks. 3. a preference with no fact at stake: the AI fills it, marked as our guess. 4. only then ask, one question per topic, never twice.
Never an invented fact. Private answers stay out. An answer typed for one job stays as typed.

## Progress
- [x] 1/5 (#5295) Count what each form taught, and look in everything saved before asking (proof: desktop/test/unit/main/ask-sources.test.js @a45847e9)
- [ ] 2/5 The screen: the right button, no file rows, no stray text (picture to the owner first)
- [ ] 3/5 Preferences filled as our own guess; a stronger second reading for the rest
- [ ] 4/5 One check before every write: no duplicate, overlapping or confusing record; an answer nobody could judge waits with its words kept
- [ ] 5/5 The questions list: optional fields, "it depends", skip for good; an answer reaches the open forms waiting on it
- [ ] Drawing only: one simple profile screen (how much of a form we can answer, the few questions that help most, everything we know by topic with its state and source). Built only after the owner's yes to the picture
- [ ] After the count of past applications, with its price: the 51 reusable old questions with no linked answer. The AI step needs the owner's yes

The first plan had 6 PRs; the counts and the look-up became one.

## Decided by the owner (23 Dec 2026)
- Preferences with no fact at stake: "Yes, fill them in (Recommended)", in Full automation too. Not facts, permits, legal, private, pay, or anything an employer can reject on. In doubt, it is a fact and stays a proposal. A guess enters What we learned as a guess.
- Past fills: "Yes, count and price it (Recommended)": read-only, numbers only, nothing to an AI. The AI step is his next decision.

## How 1/5 works
- A question a saved line answers is not asked. The line is named to the next fill (`app-core/src/saved-pointers.js`). A form that still leaves the field empty puts the question to the person.
- Per form: `formCounts(storage, jobUrl)` (`desktop/lib/learning-counts.js`); records held today: `recordsHeld(storage)` (`desktop/lib/learning-day.js`). Numbers only, on this computer; unknown is absent, never 0.
- For each answer only proposed: its kind, and whether the person took it as it was (`offersOf`, `desktop/lib/answer-chain.js`).

## Left, not planned
- Learning ahead of need (asking before a form does).
- Sending the counts: one sender, in the telemetry plan.
