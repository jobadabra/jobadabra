# Gmail through IMAP with an app password

Owner, 8 Dec 2026, after Google asked for a paid CASA security assessment (6 Dec, due 6 Mar 2027) for `gmail.readonly`:
"To me, this is crazy amount of money for a developer to afford to pay, just to develop an integration with Google for his app".
Chose via AskUserQuestion: "IMAP + app password (Recommended)".

Why: `gmail.readonly` is a restricted scope. Any app that reads Gmail through Google's API and sends data to a server
(Jobadabra: Claude Haiku sorts each mail, results go to Notion and Telegram) needs a yearly lab assessment (~$540-900 at the
cheapest labs) before Google verifies it; until then every user sees "Google hasn't verified this app". IMAP with an app
password needs no Google review at all. Jobadabra runs on the user's computer, so the app password stays in the user's own
Keychain / Credential Manager and never reaches a Jobadabra server.

Calendar stays on Google sign-in: `calendar.events.readonly` is only "sensitive", verified by Google for free, so once the
shared Google app asks for Calendar alone the red warning goes away.

Owner, 8 Dec 2026, asked via AskUserQuestion: "IMAP only (Recommended)", then "but keep the existing code/functionality", then "just comment it,
hide/disable it": the app offers Gmail only through IMAP + app password and Google sign-in asks for Calendar only; the Google-sign-in Gmail route
stays in the code, off behind one switch (off by default), its UI hidden and its tests kept (own Google app users, and a way back with CASA).

## Target
- Settings → Gmail: "Connect Gmail" asks for the Gmail address and an app password, with a guided 3-step dialog
  (turn on 2-Step Verification, create an app password at myaccount.google.com/apppasswords, paste it), a Test that signs in,
  and plain words for each failure (2-Step off, wrong password, IMAP blocked by a work account's admin).
- Settings → Google Calendar: "Connect Google" asks for Calendar only.
- The engine reads mail through one interface: today's `Google.search / message / snippet / profile`
  (src/sources/google.py). A new `GmailImap` (src/sources/gmail_imap.py) implements the same four methods:
  search with Gmail's own search syntax (IMAP `X-GM-RAW`) on the All Mail folder found by its `\All` flag (its name is
  translated per language), ids = `X-GM-MSGID` in hex, which is the Gmail API message id, so mail already logged is
  never logged twice (proved by a test before anything else is built on it).
- People already connected through Google sign-in keep working; the app suggests switching once.
  People with their own Google app (src/sources/google_setup.py) are unchanged.

## PRs
| PR | What |
|---|---|
| 1/4 | Engine: `GmailImap` reader with the same interface, Keychain item, chosen by `src/ai/mail.py` when an app password is saved; tests on a fake IMAP server |
| 2/4 | Settings: the Gmail card and its 3-step dialog (screens shown to the owner before the commit), in all 7 languages |
| 3/4 | Connect Google asks for Calendar only; the Gmail offer (pages/gmail-offer.js) opens the new dialog; the warning dialog stays, reworded for Calendar, until Google verifies the Calendar-only consent screen (owner, 8 Dec 2026: "Ship, keep warning") |
| 4/4 | Always on (GitHub Actions) reads the app password from a repo secret set from the Keychain; privacy policy wording (web repo) |

## Owner steps (not PRs)
- Google Cloud console, project job-pilotto-z8e67y → Data access: remove `gmail.readonly`, keep `calendar.events.readonly`,
  then reply to Google's 6 Dec email that the restricted scope is withdrawn (draft prepared for the owner to send).
  Only after 3/4 ships, so no released app asks for a scope the project no longer lists.

## Risks
- 30-50% may give up on the extra setup (one indie developer's estimate). Measure: Gmail connects started vs finished.
- App passwords need 2-Step Verification, and some work accounts block them; Google may narrow them further. The Google
  sign-in path for Gmail stays in the code (own Google app), so it can come back, with the assessment, if needed.

## Progress
- [x] 1/4 Engine reader (#4525) (proof: tests/unit/sources/test_gmail_imap.py @a212f205)
- [x] 2/4 Settings Gmail card and dialog (#4529) (proof: desktop/test/unit/main/gmail-imap-handlers.test.js @36fe7f55)
- [x] 3/4 Calendar-only Google sign-in (proof: tests/unit/sources/test_google_calendar_only.py)
- [ ] 4/4 Always on and privacy wording
