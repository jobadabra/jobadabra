# A beta listing of the Chrome extension

Owner, 12 Dec 2026: go on the plan, "start with PR 1 (stand-down + beta zip)"; test builds use the same beta item. It replaces "betas never go to the store" (owner, 26 Oct 2026) for the beta item only.

Why: only a stable release goes to the Chrome Web Store, so a beta app waits for its extension. The last four stables reached the store 2 to 4 days after their build.

The beta item is a second, unlisted store item, `Jobadabra BETA`, with its own ID and the same code. Publishing needs no stored key; one public repo variable, `CWS_BETA_ITEM_ID`, names it.

## Progress
- [ ] 1/3 One copy works at a time: the app names our extensions in order, a copy that finds an earlier one in its Chrome profile rests and says so. The beta package: `node tools/store-zip.mjs --beta <out.zip>`.
- [ ] 2/3 The app picks the listing by update channel (beta and test builds: the beta item), puts that copy first, and says how to switch.
- [ ] 3/3 Each approved beta is published to the beta item, with a read-only check first.

## Order
1/3 must be in a stable release before the beta item is offered: a copy from before it cannot rest. Then the owner creates the item in the developer dashboard (the store's API cannot), and 2/3 and 3/3 follow.
