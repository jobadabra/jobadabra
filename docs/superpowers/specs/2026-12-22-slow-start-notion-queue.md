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
2. Fewer requests for each read of an application's saved state (`src/stores/notion.py` `section`, `set_section`).

## When the copy is wrong
Notion stays the truth. Notion never says that a row was deleted, so each load also looks at one block of 100 rows again, the next block each time:
a deleted, missing or wrong row is right again once its block was looked at. A finished round has compared every row.
A copy that is missing, broken, without its marker, or without a finished round for a week is read whole. A row the app itself trashes leaves the copy at once.
The local log says how many rows changed, were gone, and were wrong without Notion naming them ("Kept table: ...").

## The number
Requests of the first 5 minutes after a start: 585 before. After 1/2, counted from the same log with the same 4 loads: 116 → 8 for this table on a computer that has the copy.
The real number is read from the log of the first version that has it, before 2/2 opens.

## Progress
- [ ] 1/2 the Jobs list reads what changed
- [ ] 2/2 fewer requests for each saved-state read
