# No Notion links in the desktop app

Owner, 3 Dec 2026: "Remove all link to Notion. Every data should be seen in the app. Even if the store is Notion."
Approved the scan's plan via AskUserQuestion: "All, as proposed (Recommended)": one small PR per screen group, screenshots shown before each commit.

Every link that opened a Notion page opens the in-app view `desktop/test/notion-parity.js` names for it; links with no in-app view go.
Connecting Notion as the store stays. Telegram messages and Always on e-mails are out of scope.

| PR | What |
|---|---|
| 1/4 | Jobs: a job's title, ⋯ menu, rejection review, in conversation, the job page's button, the run box's job link |
| 2/4 | Focus, Prep, Recent activity mail lines: the job page or Prep |
| 3/4 | Interviews (rows, ⋯) and interview practice moments |
| 4/4 | Profile, Strategy, Settings → Data, Recent activity run links, the Focus funnel, notes; the words that send people to Notion |

## Progress
- [x] 1/4 Jobs (proof: desktop/test/unit/renderer/job-panel.test.js)
- [x] 2/4 Focus, Prep, Recent activity mail lines (proof: desktop/test/unit/renderer/no-notion-fallbacks.test.js)
- [x] 3/4 Interviews and practice moments (proof: desktop/test/unit/renderer/no-notion-fallbacks.test.js)
- [x] 4/4 Profile, Strategy, Data, run links, funnel, notes, wording (proof: desktop/test/unit/renderer/no-notion-fallbacks.test.js)
