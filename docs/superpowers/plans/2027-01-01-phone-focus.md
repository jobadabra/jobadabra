# Phone Focus shows what the Mac shows

Goal: the iPhone's Focus screen shows the same items as the desktop app's: Your move, Waiting on them, Suggestions.

The shared cases are in `desktop/test/fixtures/phone-focus-cases.json`; the Mac's test and the server's test read the same file.

## PRs
1. The shared cases and the Mac's test.
2. The Mac's locked copy carries every place, in the Mac's order, with counts, inside the copy's size limit. The lists on our server before a move stay as they are. Needs the privacy sentence live first.
3. The server works out the same list for a moved account (jobadabra-web).
4. Rows only a computer can make are written to the account by the Mac, each with its time, and old ones go away.

## Progress
- [ ] 1
- [ ] 2
- [ ] 3
- [ ] 4
