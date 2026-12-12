# Keep the Chrome extension up to date with the app

Owner, 12 Dec 2026: "I think I'm not having the latest chrome extension... Can we add a popup to update the chrome Jobadabra extension every time there is a new version?" Chosen: "1–3 now, 4 next".

A stable release sends its extension to the Chrome Web Store; Google reviews it, then Chrome updates each copy on its own schedule. A beta app is ahead of the store.

## Progress
- [x] 1/3 (#4606) Self-update: a store copy that is behind the app asks Chrome to look in the store (at once for a new version, then every 6 hours) and loads the downloaded update when no form is being filled. An unpacked copy keeps its own reload. (proof: desktop/test/unit/extension/extension-store-update.test.js @10934e2e)
- [x] 2/3 (#4609) Card in the app while the extension is still behind: the two versions, one button with the exact step, whether filling still works. While the store itself is behind: "A newer extension is on its way from the Chrome Web Store", no button. (proof: desktop/test/unit/extension/extension-update.test.js @5d807142)
- [x] 3/3 (#4614) The version and "up to date" / "update available" in the extension's settings page and in the app's Settings. (proof: desktop/test/unit/extension/extension-store-update.test.js @a1968bfe)

The beta listing in the store has its own plan: [2026-12-12-extension-beta-listing.md](2026-12-12-extension-beta-listing.md).
