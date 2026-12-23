// What our site and the desktop app must agree on about Always on: one number, read by both (the site takes app-core from this repo).

/** Our servers pause a person's searches after this many days without the app being opened; the app's words say the same number.
 * Why (owner, 23 Dec 2026: "14 days, with a check (Recommended)"): it was 3 since 3 Dec, because a forgotten search kept mailing jobs for two weeks. Now the site's mail two days before the pause
 * names the search and asks if it is still right, so a person who opens the app every second week keeps their search. */
export const PAUSE_AFTER_DAYS = 14;
