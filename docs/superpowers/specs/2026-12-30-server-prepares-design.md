# The server prepares an application (step 4 of the server design)

**Status: approved for building, switched off. Nothing in it sends an application.** The owner approved the server design and its build order on 30 Dec 2026; this is the groundwork for step 4, "server prepares without sending, compared with the Mac".

## Goal
A job found while the Mac is off gets a tailored CV, a cover letter and its answers on our servers, made by **the same code** the Mac runs, and then waits.

## Today: where each step lives

| Step, from "job found" | Where | Reads | Writes | On the server today |
|---|---|---|---|---|
| Find and score | Python `src/daily_search.py`; on the server `src/hosted_run.py` | search settings, profile | matches | Yes |
| Kit (answers, eligibility, letter text) | Python `src/ai/kit.py` | profile, standard answers, letter style, CV facts (`JOBADABRA_ABOUT_YOU_FILE`), posting | application record, kit section | Code is there; the hosted run passes `--auto-kit-max 0` and gets no answers or CV |
| Form check (read the form, nothing filled) | `desktop/lib/apply-readiness.js`; server twin `desktop/ready-fill/read-night.mjs` | the page | `apply_readiness` | Yes (the read) |
| Match required questions to saved details | `desktop/lib/triage-match.js` | verdicts, contact, answers, through the app's store | the check's `match` | No |
| Tailored CV | `desktop/lib/cv.js` `tailor`, `applyTailoring`; `desktop/lib/kit-handlers.js` `tailorOne` | `cv.json`, `cv.pdf` or `cv.docx`, style, about-you, experience bank | `cv/tailored/<code>.{json,pdf}` | No |
| Tailored cover letter | `desktop/lib/job-letter.js`, `job-letter-handlers.js` | tailored CV, kit letter, about-you, contact | `cover-letter/jobs/<code>.{json,pdf}` | No |
| Print to PDF, read the person's PDF | `desktop/lib/cv-windows.js` | HTML, PDF | PDF, page pictures | No (Electron windows) |
| Pack the job for the server | `desktop/lib/ready-batch.js`, `cloud-runs.js` | all of the above | encrypted batch | Mac only |
| Answer the form's fields | `app-core/src/extension.js`; server `desktop/ready-fill/night-ai.mjs`, site `api/ready-ai.js` | kit, facts, the real fields | answers | Yes, at fill time |

A scheduled run today waits for the Mac for one reason: the tailored CV and letter are made only there (`desktop/lib/scheduled-apply.js`, `prepared`).

## What stops that code from running in a container

Measured on 30 Dec 2026: `cv.js`, `job-letter.js`, `cv-inplace-run.js` and `cv-windows.js` were run under plain Node with a headless Chromium in place of Electron's windows, a fake AI and a made-up person. Base CV printed, the person's PDF edited in place, page picture drawn, letter printed: all worked, about 1 s.

| Blocker | Where | Size of the fix |
|---|---|---|
| Electron windows | `cv-windows.js`, `cv-look.js` `probeWindow` | `BrowserWindow` is already passed in: a small adapter over Playwright is enough |
| The document code pulls in most of the app | `cv.js:16` imports `isFormOf` from `apply.js` (it lives in `form-address.js`); `ai/names.js` imports every engine | Done in 1/5: 714 files became 37 |
| Steps written inside an IPC handler | `kit-handlers.js` `tailorOne` | Move the steps to one function both sides call |
| About-you, experience, contact are read through the app's store | `about-you.js` `aboutYou`, `experience.js` | The Mac sends them already built (below); `tailor` and `draft` already accept them |
| Fonts for letters the person's PDF does not hold | `pdf-edit/fonts.js`: installed fonts, then Google Fonts, then a free twin | The server has few fonts, so it may pick another one. Named in the record; the side-by-side check reports it |
| Word CV | `office.js`: LibreOffice on the Mac | Not in the server images. See decision 3 below |
| Keychain, file paths | `storage.secret`, `storage.path` | A small storage object over a temporary folder |
| The person's own Claude Code, Codex, Antigravity | runs on their computer only | Cannot run on a server. See decision 2 below |

No Python rewrite: the kit is already Python and stays Python; the CV and letter are JavaScript and stay JavaScript.

## Design

| Piece | Choice |
|---|---|
| Kit | The hosted engine run (existing image), with auto-kit on and the answers, CV facts and letter style given as files |
| CV and letter | A `prepare` task in the existing apply-runner image (Node and Chromium are already there) |
| Order | Kit → form check → CV and letter, so a job that is not eligible or whose form needs the person costs no tailoring. Same order as the schedule |
| Sending | The `prepare` task imports neither the Submit gate nor the fill. A guard test holds that |
| Switch | Off by default, the owner's account first |

### Inputs from the per-person store (names as in its spec, jobadabra-web#875, not approved yet)

| Input | Content |
|---|---|
| `texts`: `profile`, `answers`, `knowledge` | as today |
| `matches`, `applications` | as today, with the posting text |
| `documents`, encrypted: files that belong to no job | `cv.pdf`, `cv.docx`, `cv/cv.json`, `cv/style.css`, `cv/assets/*`, `cover-letter/letter.json` and `.pdf` |
| `settings.prepare_inputs`, written by the Mac when the facts change | `version, madeAt, cvHash, cv, cvBase, known, about{kit, cv_tailor, letter}, contact, letterStyle, work, search, ai{kind}, acceptConsents, clickDropdowns, allowIneligible` |
| Key vault | the person's own API key. The container never gets it: it asks the site with its run token and the site makes the AI call, as `api/ready-ai.js` does today |

`prepare_inputs` is derived on the Mac so the server never parses the texts a second time. The about-you bundles already leave out salary and sensitive answers for letters and CVs (`about-you.js` `READERS`).

### Outputs, per job
The same shapes as the Mac's: application record, kit section, tailored CV PDF and letter PDF with their records, plus `prepared {state: ready | waits | skipped, reason, by, inputsVersion, madeAt}`. Every record carries `rev` and `writer`: a server write names the rev it started from, is refused whole if the record moved, and leaves alone anything the person wrote (`source: you`). `prepared` is a new application field.

## The same as the Mac: how it is shown

Made-up people and recorded job postings, both paths, **the same recorded AI answers**, so no AI money is spent.

| Compared | Must be |
|---|---|
| Each request sent to the AI | identical |
| Tailored CV record and letter text | identical |
| PDF text and page count | identical |
| Page pictures | within a stated pixel difference |
| Fonts used | listed; a difference is a finding |

Linux runs in CI against the committed expected files; the Mac side is run by hand on the owner's Mac.

## Which AI answers, and what one application costs

| The person uses | On the server |
|---|---|
| Free AI | the same site route, with their install's own limits |
| Pro | the same route; Claude on the measured steps. **To fix:** `api/ready-ai.js` labels every call `ready-night`, so preparing must send the real step names (`kit`, `tailor`, `job_cover_letter`) or Pro gets the Free model |
| Own Claude API key | the site calls Claude with it; the key stays outside the container |
| Own OpenAI, Gemini or OpenRouter key | not in the first version: waits for the Mac |
| Their Claude Code, Codex or Antigravity plan | waits for the Mac |

Nothing switches engine by itself.

Token averages are from the site's own `ai_calls` counts (read 30 Dec 2026, all on Workers AI), priced at Claude Sonnet's $2 in / $10 out per million. Claude counts tokens somewhat differently, so read them as estimates.

| Step | Tokens in / out | Claude Sonnet | Our Free AI cost |
|---|---|---|---|
| Kit | 14,400 / 870 | $0.038 | $0.0017 |
| Tailored CV | 6,400 / 2,800 | $0.041 | $0.0015 |
| Cover letter (no measurement: assumed) | 6,000 / 450 | $0.017 | under $0.001 |
| **Prepare one job** | | **about $0.10** | **under $0.01** |
| Later: form answers | 16,000 / 770 | $0.040 | $0.0018 |
| Optional: score again with the new CV | 7,300 / 300 | $0.018 | $0.0008 |

Container time is not measured yet; the first server PR measures it.

## When it stops and waits for the person

| Case | Known | State shown |
|---|---|---|
| A required question with no saved answer | form check + match | waits: needs your details |
| Employer account or sign-in needed | form check | waits: account needed |
| Robot check | form check | waits: your check. The server never solves it |
| Code by e-mail | only once a form is filled or sent, so preparing may not see it | waits at that later step |
| LinkedIn job | the address | skipped: LinkedIn stays on your computer |
| Not eligible | the kit | skipped, unless the person allows it |
| Posting closed, or no posting text | form check, kit | skipped |
| Form unreadable, or a 401, 403 or 429 | form check | waits; no retry |
| The CV or letter failed a check, or the AI limit is reached | tailoring | waits; never the main CV in its place |
| `prepare_inputs` missing or older than the CV | the store | waits for the Mac |

## Before a later step may send (not built here)

1. The owner's new words for the rules that today say each job's CV and letter are "made on the person's computer" (CLAUDE.md, Safety: Apply for me).
2. The person's own yes to new consent words: their CV and answers are now **kept** on our servers, not held for a day.
3. The account change the store depends on is live (Server store's precondition).
4. The side-by-side check passes, and the owner has compared real documents of their own account.
5. The owner's rule for sending by itself: minimum fit, jobs a day, how to stop.
6. One owner per application and one Send (computer or server), and the existing Submit gate, unchanged.
7. Stop, Cancel and "Delete everything" reach the prepared documents.
8. Sensitive details, at the person's storage yes: `recheckSensitive` (`desktop/lib/question-verdicts.js`) judges older answers again; an answer that is sensitive, unjudged or not yet rechecked goes neither into `prepare_inputs` nor into the account's ordinary answers, only into `texts.sensitive` with the separate sensitive yes; the push then says the answers were screened (`screen`, Server store's spec). (proof for the hold-back: desktop/test/unit/main/sensitive-traits.test.js)

## The owner decided

30 Dec 2026, asked via AskUserQuestion: "Yes, start (Recommended)", to these four.

| # | Question | Decision |
|---|---|---|
| 1 | Sensitive answers (health, disability, ethnicity, religion, sexual orientation, criminal record) on the server | Only with the person's own separate yes; without it those questions wait |
| 2 | A person whose AI is their own plan (Claude Code, Codex) | The server waits for their Mac |
| 3 | Word CVs | Wait for the Mac in the first version |
| 4 | Which jobs the server prepares | Fit 70 or more, at most 3 waiting |

Not decided by this: anything that sends, any switch turned on, real AI spend, real people's data on the server, and new words for the "made on the person's computer" rules.

## Progress

- [x] 1/5 Cut the links that dragged the app in, so the document code stands alone (714 files to 37; guard `desktop/test/guards/rules/document-code-stands-alone.test.js`). Mac behaviour unchanged. (proof: desktop/test/guards/rules/document-code-stands-alone.test.js)
- [x] 2/5 The CV and letter steps live in `desktop/lib/prepare-cv.js` and `prepare-letter.js`, used by the Mac's Tailor; a test runs them under plain Node with a stand-in AI and printer. (proof: desktop/test/unit/cv/prepare-documents.test.js)
- [x] 3/5 The Mac can build `prepare_inputs` (`desktop/lib/prepare-inputs.js`; nothing calls it or uploads it yet); documents made from it in an empty folder equal the Mac's own. (proof: desktop/test/unit/cv/prepare-inputs.test.js)
- [ ] 4/5 (jobadabra-web, off) Headless window adapter and the `prepare` task; the side-by-side check.
- [x] 5/5 (off) The kit in the hosted run, from the same inputs: a `prepare {inputs, answers}` block in the run's config turns kits on for at most 3 jobs a run at fit 70+; nothing of it is pushed back with the state. The site sends no such block. (proof: tests/unit/engine/test_hosted_kit.py)

Left open by 5/5, before the site may send the block: it must hold only screened answers (item 8 above); "at most 3 waiting" is kept per run only; the drafted kit stays in the server's state and is not yet returned to the Mac.

Private questions (owner, 31 Dec 2026, relayed by the Coordinator session): answers to them are never stored on our servers, so a kit drafted here has each of them empty (`src/ai/kit_private.py`; proof: tests/unit/engine/test_hosted_kit.py). The standard answers the site would send must hold none either.

Later, not in this plan: matching required questions on the server (`triage-match.js` needs the store), Word CVs, other engines' keys.
