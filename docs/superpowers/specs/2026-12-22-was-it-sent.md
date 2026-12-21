# Was it sent? The app finds out by itself (A128)

Seen live on 0.9.87, 21 Dec 2026: two applications whose Send had no known result were filled again after an update, with "Form filled: a few things left for you" beside "Was it sent?".

Owner, 22 Dec 2026: "Let's make sure that we collect enough data/logs/evidences so that we can answer this question programtically, withouth relying on user... Most probably, user will not know the answer, because our live preview and session state display is not very reliable. So he might be confused at all. The only way he could know is by seeing a gmail confirmation or not. But that we can do as well."

## What the app does
1. **At the press:** record whether a send request left the page and how the site answered it. Only the status and the time, never an answer or an address.
2. **Still unclear:** look for the confirmation email a few minutes later, then again over the next day.
3. **With proof:** mark the application Sent or Not sent by itself, and say why in its row.
4. **Without proof:** "Not confirmed yet". No email is not proof that it was not sent.

Until it is known, the form stays closed after a restart. A form the site itself refused was not sent, so it comes back with its answers.

## Never
- Send again by itself.
- Fill a form again while its Send may have arrived.
- Decide what a page or an email means from a list of words: that is the AI's judgment.

## Progress
- [x] 1/2 The form stays closed after a restart until its Send is known (proof: desktop/test/unit/main/unsure-restore.test.js)
- [ ] 2/2 The site's reply at the press, then the confirmation email, settle it; a signal tells us how often it stays unknown. A picture of any new words goes to the owner first
