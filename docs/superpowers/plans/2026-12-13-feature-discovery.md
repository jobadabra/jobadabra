# Feature discovery (fd): one "next feature to try"

> **Verdict:** one list of features, each with its moment; at most one unasked thing a day, instead of more pop-ups.

Owner, 13 Dec 2026: "Yes, as drawn" (the blue line, the 8 features, the limits, the mini-tours, New in this version, the Monday line) · "Shorten to 8" (the first tour: Focus, Jobs, the More menu, a sample job, Applying, Notifications, Search & commands, Send feedback).

## Progress
- [x] 1/4 Site: "Used after a hint" on App usage, the privacy line, /open for Interviews (web #719) (proof: none: merged in the private site repo as 6d53560)
- [x] 2/4 App: the list, the daily limit, the 8 hints, the events; the tip line removed (#4672) (proof: desktop/test/unit/main/feature-hints.test.js)
- [x] 3/4 App: 4 mini-tours, New in this version, the 8-stop first tour, the missing Profile fact (proof: desktop/integration/app/screen-mini-tours.test.js)
- [x] 4/4 App: the Monday line, or the top missing fact (proof: tests/unit/ai/test_try_line.py, desktop/test/unit/main/weekly-line.test.js)
- [x] After the plan: languages also counted from what postings require (proof: tests/unit/engine/test_languages_asked.py, desktop/test/unit/main/asked-facts.test.js)

## In short
The app keeps one list of features. Each has a condition read from what the person has done. When one is true and the feature was never used,
a blue line appears on the screen it concerns, with one button and "Not now". One a day at most. The same list gives one line in the Monday message.

## 1. The list
Built on `desktop/lib/feature-rules.js` (#4666). `ready` there means "could use it"; a hint needs a stricter `hintWhen`.
In this order; the first one true on the screen the person is on wins.

| Feature | Ready when | Where | Words (en) | Button |
|---|---|---|---|---|
| Preparation | interview in the next 14 days, its preparation exists, never opened | Interviews, over Next up | Your preparation for {company} is ready. Likely questions, with answers drawn from your own CV and experience. | Open it |
| Review of a recording | a recording is transcribed, no review yet | Interviews, over Next up (on Recordings its own "Review & save" is beside it) | See how the interview went. What worked, what to practise before the next one. | Try it |
| Record an interview | an interview within 2 days, nothing recorded yet | Interviews | Record your interview with {company}. You get a transcript and a review. Everyone on the call must agree first. | Try it |
| Tailor CV | 3+ Strong matches (70+), no tailored CV; the open job has a "+N possible" | the job's panel | Tailor your CV to this job. Your own experience, reworded for this posting. It can take the match from {a} to {b}. | Try it |
| Apply to several jobs | 3 jobs applied one by one, 3+ Strong matches left | Jobs, under the notice bar | Apply to several jobs at once. You applied to {n} jobs one by one. Pick your strong matches and Jobadabra fills all their forms. | Try it |
| Check CV against the job | the job's panel opened for 5 jobs, check never used | the job's panel | See what this posting asks that your CV does not say. | Try it |
| Import a job | 5+ days of use, 1+ application, none imported | Jobs, under the notice bar | Found a job elsewhere? Paste its link and it gets a score and a CV like the others. | Try it |
| Calendar | 2+ interviews coming up, tab never opened | Interviews | Your interviews in one calendar. | Open it |

"Try it" does the thing or opens its own screen; it never submits, sends or turns on automation. ⌘K keeps every action.

**Left out on purpose, because something already says it at the right moment:**
- Re-score: the "Old scores" row of the Jobs bar.
- Ready to send: on by default since #4660, with its own one-time notice. Nothing to discover. ("Applied by hand 3 times" goes to Apply to several.)
- Gmail, LinkedIn, Telegram/e-mail, Always on, the extension: their Suggestions card and their own moment.
- Questions, Reports: they count as ready only once seen, so "never saw it" cannot be told.

## 2. Limits
- One unasked thing a day, over everything: a hint, a mini-tour, "New in this version" and the connection pop-ups share one daily slot. Today the pop-up slot allows one per app start.
  Exempt, because the person is waiting on them: an application that needs them, a sign-in code, the answer to their own press.
- "Not now": back after 7 days, at most twice shown, then never. Ignored (on screen, no press) counts the same after the day ends.
- Used in any way: never again. None in the first day after setup, during an apply batch, with a dialog open, or in picture runs.
- A hint never repeats a button next to it: on Interviews the "Prep" button steps aside while the hint shows.
- It is a line in the page, not a pop-up, so the "no button in a pop-up" rule holds. No setting to turn hints off: the limits are the off switch.

## 3. What exists today
| What | Verdict |
|---|---|
| The feature steps and rules | **Keep**, the base. Marks are kept on the computer always; sending stays tied to Technical reports. Today the tracker is off without them. |
| First-launch tour | **Keep, shorter** (to 8 stops) |
| Tour card, sample job | **Reuse** for the mini-tours: `showTour` takes a list of stops and a "seen" key. After the More menu's stop merges (#4668). |
| Pop-up slot (Gmail, Always on, notifications, Ready notice) | **Merge** into the one daily limit; their words and conditions stay |
| Suggestions card, Jobs bar | **Keep**: advice about the search, and problems. Hints do not go there. |
| Focus "Your move" | **Keep**: things waiting for the person, not features |
| "Better writing with your own AI" line (own-key hint) | **Keep**: shown once, under a result |
| Tip line on Applying (`tips.js`, `tips-view.js`) | **Remove**: hidden since 8 Dec (#4555). `tips-pool.js` stays, the extension's panel uses the same pool. |
| "What's new" link in the corner | **Keep**, and the new card links to it |

## 4. Mini-tours (2–3 stops, once, the first time the screen opens)
| Screen | Stops |
|---|---|
| A job's panel | Match · Application · Documents (the panel has no ⋯; the first tour shows the row's More menu) |
| Applying, first session | where each application stands · what needs you · how far the form is (only while its card shows) |
| Interviews | Record · Preparation · Calendar |
| Profile (owner, 13 Dec 2026) | CV · Your details · What we learned |
Not on the day of the first-launch tour, and it takes that day's slot. Working on ends it, as today.

**New in this version:** after an update, one card, only if that release lists something (at most 3, newest first, each with "Show me"). A fresh install sees none. The list is a file in the app (`desktop/renderer/whats-new-list.js`), written in the PR that adds the feature.
It is a card at the top of Focus, for the day or until closed.

**The Profile, from real moments (owner, 13 Dec 2026: "Yes, add to fd"):** a line on Jobs names the one fact most forms asked for and the Profile lacks: "Add your notice period once. 4 forms asked for it." [Add it]
opens Fill your details on that fact. Counted from stored form checks and from what fills met, at least 2 forms, 8 facts (`desktop/lib/asked-facts.js`). Each fact has its own "at most twice". Scorer gaps are left out.
Languages also count from the open jobs whose posting requires one (owner, 13 Dec 2026: "Languages only, free"): "Add your languages once. German: 3 jobs ask for it." The larger count wins, never the sum.
English is not counted: most postings ask for it, so it would hide the one worth naming. Read by the search already; no AI call.

## 5. The Monday message
One line at the end of the weekly report: "One thing you haven't tried: {feature}. {what it does}. [Open]".
- No extra message: no weekly report, no line. "Weekly summary" off means no line either.
- The app picks the feature and passes only its fixed name to the engine; the engine owns the words (7 languages).
- [Open] uses the site's /open page. Today it opens Jobs or Applying only, so it needs Interviews and one feature name. It only shows the place, never starts work.
- A report made on GitHub (the older Always on) has no marks, so it has no line.
- It uses the same list and the same "at most twice".
- No feature to name: the top missing fact instead ("Add your notice period once. 4 forms asked for it."). Never both.
- It starts no 7-day pause: [Open] lands where the hint with its button can show. The line and the hint together are shown at most twice.

## 6. Measuring
- New event `feature_hint` {feature, where: app | tour | weekly, answer: shown | opened | not-now}, once each per person. Same switch as the other reports.
- `feature_step` "used" carries `hint: true` when a hint came before (the four steps stay as they are).
- The App usage card gets "Hinted" and "Used after a hint", as "4 of 11". It says what followed a hint, not what the hint caused.
- The privacy page's line is checked before the first release that sends it.
- Not shown as a trend until 10 people were hinted for a feature.

## 7. PRs (4)
| PR | Repo | What |
|---|---|---|
| 1/4 | jobadabra-web | Admin columns, privacy line, /open for the new places |
| 2/4 | jobadabra | The list, the picker, the one daily limit, the 8 hints, the events; the tip line removed. After #4666 |
| 3/4 | jobadabra | The 3 mini-tours, New in this version, the shorter first tour. After #4668 |
| 4/4 | jobadabra | The Monday line |
Tests: the picker with a fixed clock (one a day, 7 days, twice, used = never, the exempt ones still show); each condition from a stored state (`desktop/test/unit/main/feature-hints.test.js`); in the real window (`desktop/integration/app/screen-feature-hints.test.js`): 3 strong matches → open a job → hint → Not now → gone.
