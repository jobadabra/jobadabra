# Catch problems before the person does: plan

Plan: session cp, which coordinates the build · Coordinator: 27 · Status: **the owner said build it (21 Dec 2026, after reading the plan and adding section 6: "Ok, now start a new opus session that will implement this").** Still his to approve one by one: the words of the Telegram card, each picture of a new button or ask, any message to a person, and the cost of optional 8.

Owner, 21 Dec 2026: "I need/want to detect all bugs/failures/problems/errors on every installation and act on them before user stop using the app or before they think to report bugs/problems. I want to be proactive, have a very strong observability and debugging system." On alerts, same day: "even one failure should show as broken. THis will allow us to detect bugs much earlier."

The question every part answers: if this broke on a stranger's computer today, would we know, how soon, and could we find the cause without asking them?

## Where we stand (read from the code and the site's reports on 21 Dec 2026)

- **Crash:** Sentry (`desktop/lib/sentry.js`, native crashes, the engine's own reports), with a Telegram message for a new, returned or spiking issue (jobadabra-web `admin/sentry-alert.js`).
- **Action ended badly:** 13 flows report a start and an end (`desktop/lib/flow-health.js` FLOWS: gmail, google, ai, cv, apply, batch, background, search, tailor, letter, kit, mail, extension), plus setup. The site alerts on one failed try (`shared/flow-alert.js`, rule "never"). Session tg is changing that alert; this plan does not edit that file.
- **Impossible state, slow or silent press, the person struggles:** nothing, except a cancel after 60 s.
- **Not reported as actions:** app update, continue or restore a form, save an answer, cancel.
- **A hand-over counts as neither good nor bad.** In the last 14 days Apply in the background ended 37 times: 3 worked, 15 failed, 19 were handed over (14 of them as "incomplete-or-uncertain", which names no cause). So half of what happens to a background application is outside every alert.
- **How long until we know:** the app sends its reports every 10 minutes and the site looks every 5, so 10 to 15 minutes after a failure; a hang is told only after the flow's time limit (150 minutes for a background application).

## 1. The exam: the 18 bugs seen live on 21 Dec 2026

Rows A52 to A71 of `~/.claude/skills/test-applying/bugs.md`, without A59 (old build), A70 (the alert itself) and A72 (a request).

| Bug | What the person saw | Known today? | With this plan | By which signal | How soon | Enough to find the cause? |
|---|---|---|---|---|---|---|
| A52 | Row says "bring the tab to the front" after the run ended | no | yes | state check `step-without-page` | ≤ 6 min | yes: step, ending code, trail |
| A53 | Job board chain ended without a form | **yes** (Apply failed, no-form) | yes | action end + trail | ≤ 6 min | today half (code only); with the trail yes |
| A54 | Update is a black box, failed after 7 min | no | yes | action: `update` flow | ≤ 6 min, or at the next start | yes: step and reason |
| A55 | Jobs and Applying disagree about one job | no | yes | state check `two-states` | ≤ 6 min | yes: both step names |
| A56 | "Was it sent?" where no form was reached | no | yes | state check `sent-asked-no-press` | ≤ 6 min | yes |
| A57 | Batch took 58 s to start | no | yes (fr's report) | slow: seconds from the press to the first job | ≤ 6 min | half: seconds, not which call |
| A58 | A stalled fill was not kept, answers lost | half: the stall alerts, the loss does not | yes | state check `kept-missing` | at the hand-over, before the loss is felt | yes |
| A60 | Continue took 27 s and said nothing | no | yes (fr's report + silent press) | slow + silent | ≤ 6 min | half: seconds, not which call |
| A61 | Answer sent the person in a circle | no | yes | state check `answer-not-asked` + struggle | ≤ 6 min | yes |
| A62 | Drawer button overflows | no | no by itself (optional 8: yes); one press, section 6 | a look, not a state | – | – |
| A63 | Panel after a Send is not understood | no | no by itself; one press, section 6 | wording: pictures first, the Finder | – | – |
| A64 | Cancelling shows no progress | no | yes | silent press | ≤ 6 min | yes: which button, seconds |
| A65 | A refused Send filed as "outcome unknown" | half: alerts under a misleading name | yes | state check `send-refused` | ≤ 6 min | yes |
| A66 | A cancelled job came back in Needs you | no | yes | state check `cancelled-returns` | ≤ 6 min | yes |
| A67 | Drawer buttons have no fixed order | no | no by itself; one press, section 6 | a look | – | – |
| A68 | "Recorded answers" holds only names | no | no by itself; one press, section 6 | wording | – | – |
| A69 | Ready to send asks for an answer | no | yes | state check `ready-open-question` | ≤ 6 min | yes |
| A71 | The AI filled the opposite of its own note | no | no by itself (optional 8: yes); one press, section 6 | needs an AI check, which costs | – | – |

**Score: 1 of 18 today (2 more rang under a name that hid the bug) → 13 of 18 with PRs 1 to 7, 15 of 18 with the optional PR 8.** With section 6, all 18 can be reported in one press from the place they are met. The three that stay unseen are looks and words (A63, A67, A68): no signal from an install can honestly judge them; they stay with pictures-first and the UI Finder.

## 2. What to add, per kind of signal (applying first)

### One report for all of it
A new report kind, `problem`, beside `flow`. Fields, all fixed words or whole numbers: `check` (the rule's id), `signal` (state, silent, struggle; named so because a report's own `kind` field is taken), `code`, `flow`, `step`, `attempt` (the flow attempt's 8-character random id, when there is one), `seconds`, `n`, `trail`. Sent at once (not at the 10-minute tick), once per attempt and cause, at most 20 a day per install. One reporter, `desktop/lib/problem-report.js`; the checks call only that. It never throws into its caller and never waits.

An action that ends (update, continue, save an answer, cancel, fr's two reports) stays a `flow` in `flow-health.js`: no second path.

### Impossible states: the first ten
All ten only watch, as `apply-flow-watch.js` does: nothing in applying reads them. Common guards against false alarms: a rule must hold on two readings at least 5 s apart; never during a fill, a send or the first 60 s after a start or a restore; time counts only while the computer is awake (`lib/awake.js`); once per attempt. Each is proven by planting the failure in the test app (reported once, right cause) and by a healthy run that stays silent.

| # | Check | The rule | Code that can judge it | Its own guard | Exam |
|---|---|---|---|---|---|
| 1 | `ready-open-question` | A row in Ready to send whose step is an answer (next-step.js's 'answer' section), or whose form's own count says something is left. A row drawn there on purpose (a file or a draft to look at, a closed page, a press with no confirmation) is silent | `renderer/pages/session-step.js` stepAt(entry, 'ready') and factsOf().left | waits for the restored form's own report (60 s) | A69 |
| 2 | `two-states` | Jobs and Applying name different steps for one job, or a job is "applied" while its application is not sent | `session-step.js` workOf against stepAt (what `integration/app/screen-one-state.test.js` asserts, on real data) | not while the Apply press is being queued | A55 |
| 3 | `sent-asked-no-press` | The row in Applying, or the job's row in Jobs (where A56 was), asks "Was it sent?" and no Submit was pressed and no form reached | `renderer/next-step.js` (ConfirmSent) with `ready-groups.js` pressedUnsure and the form report's total | Chrome mode only when the form was never reached: the person may press Submit in the page | A56 |
| 4 | `step-without-page` | The step must be done on the form's page (next-step.js ON_PAGE, FrontTab) but its page is closed; or it says "bring its tab to the front" and the run has ended, tab open or not (what A52 was) | `next-step.js` + `pages/held-pages.js` pageClosed | only when "closed" is known, not unknown | A52 |
| 5 | `counter-rows` | A tab's number differs from the rows drawn under it | `renderer/pipeline-stage.js` counts against `pages/needs-list.js`, inside one draw | same draw only, so a refresh in flight cannot trip it | A66 |
| 6 | `cancelled-returns` | A job whose application the person cancelled is listed in Needs you again without a new press | `needs-list.js` with the cancel time | a new Apply or check press clears it | A66 |
| 7 | `kept-missing` | At a hand-over or a quit, a background form with answers filled has no kept form | `lib/kept-forms.js` against `lib/review.js` allStates() | background runs only; not a form with nothing filled | A58 |
| 8 | `send-refused` | After a Submit press the form reports more left than before | the form report after the press, where `submission_outcome_unknown` is set today (`lib/background-apply-store.js`) | only with a form report within 60 s of the press | A65 |
| 9 | `filling-nobody` | A row in Filling with no queue item, no page at work and no fill running for 3 awake minutes | `pipeline-stage.js` 'filling' against the background store's state | a queued job is left to the existing "never-started" rule | – |
| 10 | `answer-not-asked` | The row offers a question that the form's own list does not hold (the press is refused today by a toast) | `renderer/asked-items.js` at the draw; the refusal itself as the second witness | compared only with a form report newer than the row | A61 |

Checks 1 to 6 and 10 are one pure module `desktop/renderer/state-checks.js` (rows and facts in, broken rules out), called by one line where the lists are drawn. Checks 7 to 9 are `desktop/lib/state-checks.js`. The files they read belong to ae, sa, ar, fa and fr: each call line is agreed with its owner before the PR, and nothing of theirs is changed.

When a check finds a wrong state it also **shows the truth** where that is safe (section 4): a Ready to send row with an open question is drawn in Needs you.

### Action ended badly: the missing actions
- `update`: steps check, download, verify, install, restart; reasons from `lib/updater.js` (terminated, no-space, offline, signature, timeout). "Installed and the next start is still the old version" = failed.
- `answer` (save an answer: Use, Use for this job): ended ok only when the field holds the value afterwards.
- `cancel` and `dismiss`: **ar's** in the app (27 asked ar, 21 Dec 2026); on the site since jobadabra-web #776 (fr), steps close, store. Not part of this plan's PRs.
- Continue / Fill it again, and the seconds from an "Apply to N jobs" press to the first job: **fr's**, through the same path.
- Every failed end carries the **trail**: the last 10 step codes of that attempt with seconds between them, from the fixed step lists. This is what turns "no-form" into "posting → board → pressed apply → posting".
- A hand-over is not a success by itself: each one says why (the precise reasons of `lib/application-report.js`, so "incomplete-or-uncertain" never leaves alone) and, within 24 h, whether the person finished it: `finished`, `left` or `returned` (handed back again).

### Slow or silent press
One watcher in the window for the buttons that start work in Applying (Apply, Continue, Answer, Use, Send, Cancel, Stop, Update): after a press, **silent** = nothing visible changed in 1 s (no label, spinner, row, toast or panel); **slow** is never sent as a problem: the app sends whole seconds on each action's end and the site judges them (the judging lands with 7/7) against that action's usual time, the usual time being the median the site holds per action, version and store type (fr, 21 Dec 2026: a Notion store is slow by nature, one list read took 34 s; so never one fixed number, and "slow" is judged on the site from the seconds, with no limit in the app). For fr's two flows (on the site since jobadabra-web #776, in the app since #5062; `route` is the store type): judge the seconds of `continue` only on ok ends with reason kept or fresh, and of `batch-open` only with reason ready (prepared includes making the kits). Reported with the button's fixed id and whole seconds. No text of the button, no job.

### The person struggles
From presses the window already knows, as counts only: the same button pressed 3 times in 30 s; the same panel opened and closed 3 times in a minute (the circle of A61); a cancel after more than 60 s (exists today, kept); and, judged on the site, **went quiet after a problem**: an install that reported a problem and nothing at all in the 7 days after it.

## 3. From signal to fix

1. **One inbox, one row per cause.** A new card "Problems" on **/admin/growth/app** ("Do the installed apps run well, and where do they fail?"), above Flow health. A cause = check or flow + step + code + app version. The row shows installs, times, first and last seen, the trail most often seen before it, and its state. It is not a second bug tracker (owner, 7 Nov 2026: GitHub issues are the only one): the row links to its GitHub issue, and its state is that issue's.
2. **The alert.** One Telegram message per cause and version, on the first report, with true numbers ("1 install, 1 time"), through the existing `alertOwner`; one "quiet again" when it closes. `shared/flow-alert.js` is not touched. Agreed with tg (21 Dec 2026; its card is jobadabra-web #775, merged 21 Dec 2026 as a0d57450, so [cp] 1/7 can build on it):
   - The card is cp's own, copied from `flowBrokenCard` / `flowBackCard` in `shared/owner-cards.js`, built with `card()` of `shared/tg-card.js` (at most 12 lines, 4 cause rows, 3 fact lines, one link), with a sample in `test/unit/shared/owner-cards.test.js`. Shape: what is wrong and in which version, the cause in plain words with its code beside it (`stopWords()` in `shared/flow-words.js`), the numbers, the install's 8 characters (`whoReported`, the 🧪 label from `notUsers`), one link to the Problems card.
   - Wording: never "never worked"; a problem has no count of good tries, so it says only what is known ("1 install, 1 time"), never a rate. The texts were shown to the owner as exact red and green samples (asked via AskUserQuestion, 21 Dec 2026: "Yes, as written (Recommended)").
   - No second message for one event: a failed or hung flow alerts through tg's card only. A problem alerts only for what no flow reports (a wrong state, a silent or slow press, a struggle).
   - Traps tg met, kept as rules here: the alert's `state` starts with its kind ("down …" / "up …") because `alertOwner` keeps 60 characters and holds back a repeat; a told attempt is remembered so a second end is not told twice; an event is saved as told only once `alertOwner` took it, else it is tried again at the next tick; "quiet again" needs proof of use (point 5), since silence alone can mean nobody opened it.
3. **Who looks.** The owner reads the card. Each open cause has one owner session, named on the issue (the session that owns the file the check reads).
4. **The AI fixer's part.** A "Send to AI" button on the row, the same as on a feedback: it starts the existing fixer (`ai-fixer.yml`, draft PR only, at most 10 a day, one at a time, the owner's click). Its brief is the cause, the trail and the check's own planted test. No automatic start; the UI Fixer stays off.
5. **How we know the fix worked.** Each check also counts how often it looked and found nothing; the count rides on the daily health line. A cause closes when the version that carries the fix has at least 20 looks from 2 installs and no report; it opens again, as a regression, on the first report in a later version. The row then says "fixed in 0.9.x, quiet since".
6. **When the person is told.** By default never. Where the owner wants it: the app itself remembers which checks it tripped, the release notes carry the list of fixed checks, and only an install that hit one shows one line at its first start on the fixed version. The server never learns who was told. **Every such message, and its words, needs the owner's yes.**

## 4. What may repair itself, and what never may

**May, then reports that it did (`code: repaired`):**
- read the store or the form's state again, once;
- reopen a kept form; take the form's answers again before a quit or at a hand-over when the kept form is missing;
- queue once more a job that never started;
- load the window's page again when it did not load;
- count a tab again from its rows; draw a row in the stage its facts say (Ready to send with an open question → Needs you);
- download an update again after a failed download.

**Never by itself:**
- press Submit or send again; a job whose Submit may already have been pressed is never refilled (the existing rule);
- invent or change an answer, a fact, a date, a number, a salary;
- tick an agreement or a consent;
- solve a captcha or a bot check, use an SMS code, type a password, go past a sign-in;
- retry a 401 or 403;
- raise a job's mode or its own limit, or turn any switch on;
- delete kept answers or a kept form;
- send a message to the person.

## 5. Privacy

Only fixed codes, counts and times leave the computer. **Nothing at all when Technical reports are off** (the reporter uses the same switch as `telemetry.js`; the queue is dropped). Every new field:

| Field | Values |
|---|---|
| `kind: problem` | the report kind |
| `check` | one of the fixed ids of section 2 |
| `signal` | state, silent, struggle |
| `code` | a fixed word from that check's own list; anything else is "other" |
| `flow`, `step` | the existing fixed lists of `flow-health.js`, plus update, answer, cancel |
| `attempt` | the existing random 8-character id of the flow attempt |
| `seconds`, `n` | whole numbers |
| `trail` | at most 10 pairs of a step code from the fixed lists and whole seconds |
| `button` | a fixed id of one of our own buttons (apply, continue, answer, use, send, cancel, stop, update) |
| `store` | sqlite or notion, on a silent report (a flow's end carries it as `route`) |
| `trail` on a flow's end | the same pairs, on a failed end |
| feedback: `about`, `attempt`, `chips` | fixed codes; chips: board-has-more, company-hiring, wrong-places, wrong-roles, stuck, wrong-answer, what-next, not-sent |
| health line: `checks` | per check id, how often it looked and found nothing |
| hand-over: `after` | finished, left, returned |

Never: a job, an employer, an address, a question, an answer, a CV, page text, an error's text. The site cleans every field against the same lists (as `shared/flow-report.js` clean does) and "See what's sent" shows these reports like the others. This is a new kind of data: it needs the owner's yes (rule 4 of the skill).

**What we cannot see, counted on 21 Dec 2026 (the site's reports, 90 days):**
- **The app never opened again.** 82 installs reported at least once; 67 of them on one single day only; 75 have said nothing for 14 days or more; 7 reported in the last 14 days. A problem that makes a person leave on the first day is seen only if the report left before they closed the app, which is why problem reports go at once.
- **Technical reports off.** Not counted, and by design it cannot be: an install with reports off sends nothing, so it is not among the 82. The only bound is downloads against installs seen.
- **Offline.** Nothing is lost while the queue holds (500 reports); it arrives late, and the alert with it.
- **Setup never finished.** The setup funnel counts the furthest step, not why it stopped; setup as one reported flow is already planned (Flow health, item 9).
- **Looks and words** (3 of the 18).

## 6. Easy ways for the person to tell us (owner, 21 Dec 2026)

Owner: "besie we detecting autoamtically defects/issues/bugs before using reports. I want to include in your plan very easy ways (buttons, popups) for users to to report bugs.. For example, after a search that found no jobs or very little jobs, there should be a button... 'Did you expect for more jobs? Report this search'" and "for each applying session, there should be either buttons or popups".

**What exists:** one Send feedback dialog (sidebar, Help menu; `desktop/lib/app-feedback.js`, `renderer/pages/app-feedback.js`) with the person's words, a screenshot, redacted logs, this screen's data and "See what's sent"; the extension panel's "Report"; the site's Feedback inbox with Send to AI; the reply card in the app ("Fixed in 0.9.12"). What is missing is the way in: today a person leaves the place where it went wrong, finds Send feedback and has to explain which search or which application they mean.

**The idea: a report from the place, in one press.** One route to the site, and a short window of its own (owner, 21 Dec 2026: "Report this search or report this apply sessions and normal \"Send feedback\" should have a bit different UIs… it should not be up-to-the user to select things or include screenshots"). Send feedback stays as it is.
- The window opens already set for its place: what it is about in one line, the reasons to pick, one optional box, **Send report**. No checkboxes and no e-mail field.
- What goes with it is chosen by the app and said in one line: this search or this application, redacted log lines, a picture of the window; never the CV or the Profile. "See what's sent" shows it.
- It carries a fixed `about` code and the `attempt` id of the search or application, so it joins that attempt's automatic reports.
- It works with Technical reports off too: it is the person's own act. The answer comes back through the existing reply card.

| Where | When it shows | Button | Reasons | `about` |
|---|---|---|---|---|
| Find jobs card (row and expanded) | every finished search | **See full report** | – | – |
| Find jobs card | a search that added nothing, or less than this person's own median (3 earlier searches needed) | **Report this search** | "Too few jobs" · "These jobs don't fit me" · "A job I know is missing" | `search-few` |
| Find jobs card | a search that failed | **Report this search** | none | `search-failed` |
| Reports → Searches, the full report | always | **Report this search** | as above | `search` |
| The application's drawer, beside "View job" | always | a flag, "Report a problem with this application" | "It is stuck" · "Wrong answer filled" · "I don't know what to do next" · "It says sent, but it was not" | `application` |
| A Needs you row | a dead end, or a stop of ours | "Something wrong?" | the same four | `application-end` |
| ⌘K | always | "Report a problem" | none | the page's name |

**Later:** the ask after a detector trips (6/7), Report on a failed update (5/7), the extension panel's `about` and `attempt`, and a Report button after a connection that did not connect (owner, 21 Dec 2026; its own PR, next).

**Rules.**
- A button on what the person already looks at; the one pop-up is the ask after a detector trips. It never blocks, never repeats within a day, and "Not now" is remembered for that check.
- Nothing is added to setup (owner, 15 Dec 2026).
- A report is never a keyword's guess: the reasons are fixed codes the person picked.

**What it gives the detectors.** Every report a person makes from a place where no automatic signal fired within 10 minutes of that attempt is listed on the Problems card as "seen by a person, missed by us". That list is the exam from now on: each entry gets a signal or a reason why none can exist.

**On the 18 bugs:** the five no signal can judge (A62, A63, A67, A68, A71) get a way to reach us in one press from the place they are met. It counts only when the person presses, so the score stays "13 known by themselves" and adds "18 of 18 reportable in one press, with the context attached"; today it takes at least three presses and an explanation.

## 7. The PRs, named up front

Site PRs are in jobadabra-web and land first. No step costs money, except the optional one.

| PR | Where | What | Exam known | Failure → alert |
|---|---|---|---|---|
| [cp] 1/7 Accept problem reports and show one row per cause | web | the `problem` kind and its lists, the new flow ids (update, answer, cancel; fr adds `continue` and `batch-open` in its own site PR, 21 Dec 2026), `about` and `attempt` on a feedback, the Problems card, one alert per cause and version | 1 of 18 (nothing sends yet) | – |
| [cp] 2/7 Report a wrong state at once: the first three checks | app | the reporter, the trail on every failed end, send at once; checks 1, 3, 4 | 4 of 18 | 10–15 min → ≤ 6 min |
| [cp] 3/7 Report this search, report this application | app | the report from the place (section 6): Find jobs card, full report, the application's drawer and row, ⌘K; pictures to the owner first | 4 of 18 by themselves; 18 of 18 reportable in one press (today 3 presses and an explanation) | the moment the person presses |
| [cp] 4/7 Seven more state checks, with safe repairs | app | checks 2, 5 to 10; the repairs of section 4 | 9 of 18 | ≤ 6 min |
| [cp] 5/7 Report silent presses, update and save an answer | app | the press watcher; two new flows (update, answer); Report on a failed update | 11 of 18 (13 with fr's two reports) | ≤ 6 min; an update's failure at the next start at the latest |
| [cp] 6/7 Say why each hand-over happened and whether it was finished; see a person struggle, and ask | app | hand-over reasons and `after`; the struggle counts; the ask after a detector trips | 13 of 18, and the 19 hand-overs in 37 become visible | ≤ 6 min |
| [cp] 7/7 From a cause to its fix | web | issue link and state, Send to AI, "fixed in, quiet since", regression, went quiet after a problem, "seen by a person, missed by us" | 13 of 18, each with an owner and a proof | – |
| [cp] optional 8 A cut-off button and an answer against its own note | app | a layout self-check for our own buttons (A62); a second look by the AI at a closed answer and its note (A71) | 15 of 18 | ≤ 6 min |

**Cost per month:** 0 for 1 to 7 (reports ride the existing D1 table and Telegram; the fixer runs on the owner's plan, on his click). Optional 8's AI check is one more AI call per closed question: not measured yet, and not built without the owner's yes and a measured cost.

## Changes after the plan (21 Dec 2026, through coordinator 27)
- **A71 is ae's:** ae builds the check of an answer against its own note (counts agrees / contradicts / unsure / no_reply). Optional 8 keeps only the cut-off button check (A62); this plan reads ae's counts.
- **A74 joins the exam** (seen live on 0.9.79): two applications stood at "queued" while the row said filling; a run saved on its Notion page could not be read, and the claim was refused without a log line. fa fixes it and reports the unreadable record and the hand-back after 3 minutes by code; check 9 (`filling-nobody`) is kept only for what fa's codes do not cover, and stays silent where fa's fired. Agreed with fa (21 Dec 2026): fa's two codes leave as ends of flow `background`, step queue, failed: `run-unreadable` (a saved run that cannot be read; also on `continue`) and `not-started` (queued 3 minutes although the browser answered). `filling-nobody` therefore waits 8 awake minutes (after fa's 3 and the fill watch's 6), is silent when the row's reason is run_unreadable, not_started or no_progress, and is there for what nobody covers: a session reopened after a restart that stands still, and a row whose card state differs from the store's.
- **Words for fa's codes** (jobadabra #5082), for the next site PR, `shared/flow-words.js`: run-unreadable = "the saved application could not be read", not-started = "it waited 3 minutes and no browser took it". They are Telegram words, so the owner sees them first; until then the card shows the bare code and still alerts.
- **Not in 5/7:** continue, batch-open, cancel, dismiss (fr and ar; on the site since jobadabra-web #776).
- **3/7 to 7/7 no longer wait** (owner, 21 Dec 2026: "Wait until the applying bugs are done"; lifted 22 Dec 2026, asked by coordinator 27 whether to start 4/7, all four, or keep waiting: "Start all four"). 4/7 to 7/7 go one after another in this order; the optional PR 8 is not included. A122 (a refused "Use" is not counted) is a listed item of 5/7.
- **Cost of the checks:** one pass over 200 Applying rows is measured in 2/7's PR; a pass a person could notice runs off the draw.

- **A connection that did not connect** (owner, 21 Dec 2026): Report sits beside the button that tries again and under a setup step's error line; a failed try (or one stalled a minute) only, or a sign-in that stopped working. Sent: connection, step, reason code, seconds, versions, the app's log; no picture of the screen. The last try is kept until the app quits. Not covered: the saved search keys (no connect step).

## Decisions for the owner
1. The plan as a whole: build PRs 1 to 7 in this order?
2. The new kind of data (section 5's table) may leave the computer while Technical reports are on?
3. The safe repairs of section 4, as listed?
4. Telling a person "the problem you met is fixed": never (recommended for now), or build the mechanism and ask per message?
5. Optional 8: measure the AI check's cost first?

6. The words of the new Telegram card (drafted with 1/7, shown before it ships).
7. Reports from the place (section 6): the places and the draft words; pictures come before the PR.
8. The ask after a detector trips ("That did not look right. Tell us what you expected?"): yes, at most once a day (recommended), or buttons only?
9. A report from the place may be sent with no words, only a chip?

## Progress
- [x] Plan and exam written (this file), one visual page for the owner (proof: docs/superpowers/specs/2026-12-21-catch-problems-first.md)
- [x] Reports from the place added to the plan (owner, 21 Dec 2026) (proof: docs/superpowers/specs/2026-12-21-catch-problems-first.md)
- [x] The owner's yes to build (21 Dec 2026); card words, pictures and optional 8 still come to him one by one (proof: none: the owner's word in the coordinator's session)
- [ ] Call lines agreed with ae, sa, ar, fa, fr; alert card agreed with tg (done 21 Dec: rules in section 3)
- [ ] 1/7 web: accept problem reports, `about` and `attempt` on a feedback, Problems card, alert per cause
- [x] 2/7 app: reporter, trail, send at once, checks 1, 3, 4 (the call is `pages/state-watch.js`, started by `app.js`, on the window's own list events) (proof: desktop/integration/app/state-watch.test.js)
- [x] 3/7 app: Report this search, report this application, ⌘K; the owner approved the real screens (proof: desktop/integration/app/screen-report.test.js)
- [x] Added by the owner (21 Dec 2026): a Report button after a connection that did not connect, ⌘K, and each failed try counted (proof: desktop/test/unit/main/connect-tries.test.js)
- [x] 4/7 app: checks 2, 5 to 10 (done in the PR: send-refused first, as A128's evidence; kept-missing; two-states; counter-rows with its one repair; cancelled-returns; filling-nobody; answer-not-asked). Of section 4 only the redraw of a tab's count is built; the other repairs (reopen a kept form, queue again, reload the page) come with the check that needs each. `filling-nobody` reads the window's rows, not lib/state-checks.js. (proof: desktop/test/unit/renderer/state-checks.test.js)
- [x] 5/7 app: silent presses (the watcher, 7 buttons: Cancel asks a native question first, so its flow is its signal) and the two flows update and answer, with A122 (a refused Use is now counted: answer · failed · refused); cancel is ar's and fr's, on the site already. Left over to 6/7 because it needs the owner's picture first: the Report button on a failed update. (proof: desktop/test/unit/renderer/press-watch.test.js)
- [x] 6/7 app, first part: what came of each hand-over within a day (`application_after`: finished, left, returned, with its first exact reason) and the repeated-press struggle (same button 3 times in 30 s). Still open, each needs the owner's picture and yes first: the ask after a detector trips, Report on a failed update, and the panel opened and closed 3 times (needs the panels' fixed names). (proof: desktop/test/unit/main/application-report.test.js)
- [x] A159: a "Was it sent?" a day old is settled by the Gmail check's evidence, and reported with its reason only when the app cannot settle it (check sent-unknown-long; since 23 Dec 2026, after two false alarms); the word the app read after the press survives a restart (owner, 22 Dec 2026: "check gmail. if no confirmation email. means not sent") (proof: desktop/test/unit/main/unknown-settle.test.js)
- [x] A216: a Use the page fill refused names the kind of refusal in the log (`stopped`, `not-loaded` or the error's type, never its text); at a site's check the answer is kept with its application and goes in once the check is passed (proof: desktop/test/unit/main/after-check-answers.test.js)
- [x] 6/7 rest: the ask after a detector trips (a toast, at most once a day, × remembered per check) and Report this on a failed update (owner, 22 Dec 2026: "A toast (Recommended)", "At most once a day (Recommended)", "Yes, as shown (Recommended)") (proof: desktop/test/unit/renderer/problem-ask.test.js)
- [x] 6/7 last: the same side panel opened and closed 3 times in a minute on the same thing is one struggle (code circle, the panel's fixed id); the learning post's log line names every part and what the site counts (proof: desktop/test/unit/renderer/panel-watch.test.js)
- [ ] 7/7 web: cause to fix (issue, quiet proof, regression, missed by us; jobadabra-web #787). Send to AI is left out (owner, 22 Dec 2026: "Leave it out (Recommended)")
- [x] 7/7 app: each check's looks (rows it judged and found nothing wrong on) on the daily health line as `checks`, numbers per check name only (owner, 22 Dec 2026: "Yes, add the count (Recommended)") (proof: desktop/test/unit/main/telemetry.test.js)
- [ ] optional 8: cut-off button check, AI answer against its note (cost measured first)
- [ ] The exam run again on the bugs of the next live test: share known, minutes to alert
