# Gmail through Truto's verified Google app

Owner, 10 Dec 2026, after the research on shared, already-verified Google apps (Unipile, Nylas, Aurinko, Truto, ...), asked via
AskUserQuestion: "Truto for good". Then: "We should still have the google app implementation/code.. It should be just
disabled/commented. Now, when switching back, leave the Google App Password implementation commented/disabled. Don't delete the code."
Then, asked via AskUserQuestion: "Short-lived token (Recommended)", "When Truto works (Recommended)", and on people already reading
Gmail with an app password: "There is only me, and that's it."

Why: Truto's Google app is CASA Tier 2 verified and live in production (https://truto.one/google), so Jobadabra needs no Google
review and no yearly lab assessment for Gmail; billing is per call ($35 per 100,000 weighted calls, read 10 Dec 2026). Accepted
trade-offs: mail passes through Truto (which says it stores none), Truto holds the Google sign-in, Truto's name is on Google's
consent screen, and Google's rate limit is shared with every Truto customer. The app never says "your mail stays on your Mac".

## Target
- Settings → Gmail: "Connect Gmail" opens Truto's connect page (`https://app.truto.one/connect-account?link_token=...`) in the
  browser; Truto returns to the site, which hands `integrated_account_id` to the app's own socket (as Connect with Notion does).
- The Truto API key lives only in a `jobadabra-web` Worker secret (`TRUTO_API_TOKEN`), never in the app. The app keeps a random
  tenant id (43 characters, Keychain only), which is the credential: the Worker (a) creates the link token for it (`POST /link-token`),
  and (b) gives the app a short-lived Truto session token for that tenant only (`POST /session-token`, 15 min). The app then calls Truto directly, so mail
  never passes our server. Fallback only if a session token cannot call email: the Worker forwards the calls (owner's second option).
  **Taken, 11 Dec 2026:** Truto's docs confine a session token to nine account routes (no `/unified/*`), so the Worker relays the reads
  (`POST /api/gmail/read`: three read paths, GET only, the account checked against the tenant, nothing kept; owner via AskUserQuestion:
  "Worker relays (Recommended)"). The session token stays for Disconnect (`DELETE /integrated-account/{id}` is on its list).
- The engine reads mail through the same interface as today (`search / message / snippet / profile`, src/sources/google.py and
  src/sources/gmail_imap.py). A new `GmailTruto` (src/sources/gmail_truto.py) implements them over Truto's Unified Emails API:
  list `GET /unified/emails/emails` with the Gmail query passed through `remote_query[q]`, one message
  `GET /unified/emails/emails/{id}` (body `content.value`, snippet from `remote_data`), address `GET /unified/emails/users`.
  Ids stay Gmail message ids, so mail already logged is never logged twice (test first, as in the IMAP plan).
- Every older Gmail route stays in the code with its tests, off behind one switch each, never deleted:
  `google_scopes.GMAIL_THROUGH_GOOGLE = False` (already off since 8 Dec) and a new `GMAIL_THROUGH_IMAP` (off from PR 4/5, when Truto
  works). Their UI is hidden, not removed. Calendar stays on the Google sign-in (calendar.events.readonly, sensitive, free review).

## To prove with the owner's Truto account before PR 2/4 (one probe, no real mail of anyone but the owner)
1. ~~A session token can call `/unified/emails/*`~~ settled by the docs: it cannot; the relay reads instead.
2. `remote_query[q]=<gmail query>` reaches Gmail's `q`.
3. The unified list returns Gmail message ids (hex), and `remote_data` carries the snippet and `labelIds`.
4. Whether the Unified API is a paid add-on on the free plan (the docs list a 402 "UnifiedAddOnRequiredError"); if it is, ask the
   owner before enabling it, or use the Proxy API instead.

## PRs
| PR | Repo | What |
|---|---|---|
| 1/6 | jobadabra-web | Worker: link token, session token, per-install tenant, no store; tests on a fake Truto |
| 2/6 | jobadabra | Engine: `GmailTruto` reader with the same interface, behind `gmail_route.GMAIL_THROUGH_TRUTO` (off: its shapes come from Truto's docs until the probe); tests on a fake Truto |
| 3/6 | both | The read relay `POST /api/gmail/read` (a session token cannot read `/unified/*`), and this repo's reader switched to it, each email fetched once |
| 4/6 | jobadabra-web | The relay reads through Truto's **Proxy** API (Gmail's own answers), not Unified: Unified is a Pro add-on ($499/month after the trial), Proxy is on every plan (probe, 11 Dec 2026); the connect link adds `&integration=gmail` |
| 5/6 | jobadabra | The reader on Proxy answers (google.gmail_email shared), `GMAIL_THROUGH_TRUTO = True`, `GMAIL_THROUGH_IMAP = False` (the app-password code and tests kept). App: Settings → Gmail → Connect Gmail in the browser (the card approved by the owner, 11 Dec 2026), the return through the app's own socket (`gmail-connect`); Disconnect removes the connection at Truto first (`DELETE /integrated-account/{id}` with the tenant's session token; Gitar on #4587), then the Keychain items |
| 6/6 | both | Always on reads Gmail through the relay; privacy policy names Truto as the Gmail processor |

## Owner steps (not PRs)
- Create the Truto account (free plan: 3 connections, 2,500 weighted calls in the first 30 days, then 429s) and send Truto's support
  the short use-case description they review before Gmail connects (https://truto.one/docs/guides/integrations/google.md).
- Put the API token into the Worker's secrets (`npx wrangler@4 secret put TRUTO_API_TOKEN`), never in the repo.
- Moving past the free plan is paid: asked before, with the measured calls per user.

## Progress
- [x] Probe with the owner's Truto account (proof: none: run on the owner's mailbox 11 Dec 2026, shapes only; Unified 404 without the add-on, Proxy answers Gmail's own shapes, ids 16-hex)
- [x] 1/5 Worker (proof: none: merged in jobadabra-web#687 @91f2fd8, a private-site PR this repo cannot point at)
- [x] 2/5 Engine reader (proof: src/sources/gmail_truto.py @9198a935)
- [x] 3/5 Read relay (jobadabra-web) and the reader switched to it (proof: src/sources/gmail_truto.py @09023d10)
- [x] 4/6 The relay on Truto's Proxy (jobadabra-web) (proof: none: merged in jobadabra-web#690 @14747c4, a private-site PR this repo cannot point at)
- [x] 5/6 Proxy reader, Settings → Connect Gmail, IMAP switched off (proof: desktop/lib/gmail-truto.js)
- [x] 6/6 Always on and privacy wording, the wording in jobadabra-web#693 (proof: desktop/lib/gmail-imap-handlers.js)
