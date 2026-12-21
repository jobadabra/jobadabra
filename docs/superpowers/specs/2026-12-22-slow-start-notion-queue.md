# Slow after a start: fewer Notion requests (A139, with A116)

Measured on 0.9.88 from the app's own request log (start 21 Dec 2026, 19:19 UTC, the first 5 minutes; a Mac under heavy load, so counts, not times):
585 Notion requests, all in one line of about 3 a second (`src/notion/pace.py`). Whoever stands in that line waits for everybody before it.

| Who asks | Requests | Why |
|---|---|---|
| Saved state of applications (`python -m src.stores call`) | 219 | 3 or 4 requests one after another for each read |
| The app itself (`desktop/lib/notion-core.js`) | 193 | 27 of its 37 addresses asked more than once |
| Jobs list (`python -m src.desktop jobs`) | 148 | 116 of them read the whole Job Matches table again on every load: 34 pages the first time, 86 s |

## The plan
1. The Jobs list keeps Job Matches on this computer (`src/notion/kept_table.py`) and asks for what changed: two requests a load instead of one for every 100 rows.
2. A saved run is read in 2 requests instead of 3 and replaced in 2 instead of 4 (`src/stores/notion_records.py`): the app remembers where it lies on the job's page, never what it says. The section is asked before its text, so a section deleted in Notion is noticed. How often the app reads it stays: those reads keep an application from being sent twice.

## When the copy is wrong
Notion stays the truth. Notion never says that a row was deleted, so each load also looks at one block of 100 rows again, the next block each time:
a deleted, missing or wrong row is right again once its block was looked at. A finished round has compared every row.
A copy that is missing, broken, without its marker, or without a finished round for a week is read whole. A row the app itself trashes leaves the copy at once.
The local log says how many rows changed, were gone, and were wrong without Notion naming them ("Kept table: ...").

## The number
Requests of the first 5 minutes after a start: 585 before. After 1/2, counted from the same log with the same 4 loads: 116 → 8 for this table on a computer that has the copy.
2/2, counted from the same log: 54 reads and writes of 9 applications took 219 requests; at most about 60 fewer.
The real numbers are read from the log of the first version that has them. The log names who asked, so 1/2 and 2/2 are told apart there; 2/2 does not wait for the number of 1/2.

## Progress
- [x] 1/2 the Jobs list reads what changed (#5155) (proof: tests/unit/notion/test_kept_table.py @450b405f)
- [x] 2/2 fewer requests for each saved-state read (proof: tests/unit/stores/test_store_record_sections.py)
- [ ] the real request counts, read from the first version that has both
