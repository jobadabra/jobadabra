# One database: the app's side

With Always on, a person's jobs and applications live in one database on our servers, which the Mac, the iPhone and the server read and write. The Mac keeps a copy to read from and to work offline. This is the Mac app's part, as four PRs.

## Progress

- [x] 1/4 Say when a person, not a run, set a job's status (proof: desktop/test/guards/rules/stage-writes-say-who.test.js @69adfd6)
- [x] 2/4 The account's database as a store behind the usual interface (engine and window), not offered yet (proof: tests/unit/stores/test_store_server.py @71b5501)
- [ ] 3/4 Its connection to our servers, this computer's sign-in, and files
- [ ] 4/4 Offered behind a switch, for one account first

## Rules

- A job sent is never shown as not sent again, and never sent twice.
- A sign-out keeps what has not been sent, and never sends it to another account.
- If the account's data was deleted and begun again, what was waiting is set aside, not sent back.
- Answers to private form questions stay on the computer.
