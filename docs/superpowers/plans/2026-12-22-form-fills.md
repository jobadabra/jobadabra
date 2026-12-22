# Reports → Form fills: list and detail (owner, 22 Dec 2026)

"clicking anywhere here should open the item." · "What I would expect is to see a key map: field -> value..." · "if we have multiple tries per job. We can have some sort of a timeline/grouping". The owner said yes to the pictures of the list and the opened job.

## Progress
- [x] 1/2 One row per job (whole row opens it, real job names, where the job is now), tries newest first, each try's field table read back from a Notion page and written for new fills, times in seconds, "latest 200", one list read at a time. (proof: desktop/integration/app/screen-form-fills.test.js)
- [x] 2/2 Field values beside each field, kept only in the person's own store: never passwords, one-time codes or keys; files by name; never in telemetry, logs or anything sent to our servers, with a guard test; "Not recorded" where none was saved. The reason a row was left is beside the row, so the grouped learnings list shows only for a fill with no table. (proof: desktop/test/guards/safety/fill-values-private.test.js)
