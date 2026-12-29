# Gmail on Always on, through Truto only

> **Verdict:** approved (owner, 15 Dec 2026: "Can we enable read gmail … on always on? But this should be configurable"; then "Yes, ON by default" for Gmail and "Ok, let's leave it linkedin only from the user's own machine"; then "Build it as designed (Recommended)"; the Safety line "Yes, as written"). Session `lm`.

## Problem
With the computer off, nothing reads the person's job mail: a recruiter's reply, an interview invitation or a rejection waits until the Mac's next Gmail check. Always on's cloud run (`src/hosted_run.py`) held no mail access by design.

## Design
- **Switch:** Settings → Always on → "Read your Gmail", on by default, on the "our servers" card only (`desktop/renderer/always-on-gmail.js`, owner `desktop/lib/hosted-gmail.js`). The "your own accounts" way is unchanged (its repo secrets, plan 2026-12-10-gmail-truto 6/6).
- **Credential:** the Mac PUTs `{tenant, account, seen}` to `/api/hosted/gmail` (install key) only while Always on runs on our servers, the switch is on and Gmail is connected through Truto; the site seals it (AES-GCM, per-account key from `HOSTED_KEK`). Switch off, Gmail disconnected (Settings → Gmail → Disconnect) or "Delete everything" → removed at once (a removal the site did not confirm is asked again hourly). A connection the Mac merely cannot read, as after a backup imported on a new Mac, removes nothing (28 Dec 2026). A stored value that cannot be read → deleted, answered 409 "reconnect" (never a 500).
- **Read:** the cloud run's `python -m src.ai.mail_cloud cloud` asks `/api/hosted/gmail/run` (run token) whether it is on and which ids the Mac handled, then reads only the Gmail check's own searches (`mail_read.query([])`, `extra_query`) through `/api/hosted/gmail/read`, which opens the seal and hands the read to the app's relay (`api/gmail-truto.js read`: the same read-only allow-list and tenant check; the Truto key never leaves the Worker). No inbox-wide sort, no Calendar, no sent mail.
- **Decisions, never text:** each new email is classified with the Gmail check's own step (`mail_read.classify`; a pitch also `opportunity.extract`), and only a decision leaves: id, sender, subject, date, kind, company, role, ≤120-character summary, interview time, lead fields. Each is its own sealed object `gmail-decisions/<when>-<id>` (no read-modify-write; the oldest go past 500).
- **Apply on the Mac:** every 10 min the app takes the decisions (`/api/hosted/gmail/decisions`), runs `python -m src.ai.mail_cloud apply` on a private file it deletes at once (the Gmail check's own per-email step, `mail_inbox.handle(decided=…)`, no AI asked; LinkedIn notification mails through the LinkedIn ledger), then DELETEs the ids applied. Applied ids are marked seen, so the Mac's own check never reads them again; the Mac's handled ids go up hourly, so the cloud skips them.

## Security rules (owner's four)
1. The Truto API key lives only in the Worker's secrets. 2. Only job mail, with the Mac check's own searches. 3. Mail text is used only to classify, then dropped; no text in logs, Sentry or telemetry (tests: `tests/unit/ai/test_mail_cloud.py`, web `test/unit/api/hosted-gmail.test.js`). 4. Switch off or Gmail disconnected → nothing is read; nothing is cached.

## Progress
- [x] 1/2 site routes (jobadabra-web #753, merged) (proof: none: the routes and their tests live in the private jobadabra-web, api/hosted-gmail.js and test/unit/api/hosted-gmail.test.js)
- [x] 2/2 engine pass, Mac sync/apply, the switch, Safety line (this PR) (proof: tests/unit/ai/test_mail_cloud.py)
- [ ] first real cloud run on the owner's account, read from the run's log (counts only)
