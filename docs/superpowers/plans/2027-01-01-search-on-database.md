# The cloud search on the account's database

Piece 5 of the one-database plan (1 Jan 2027): the search on our server reads and writes the account's database, with no state file and no config upload. Off until
`SEARCH_STORE=database` is set; that waits for the owner's privacy question and for the account to have moved.

## PRs
1. Memory and records as rows (`src/hosted_rows.py`, `src/hosted_database.py`), off.
2. Settings and profile read from the same rows Server applying reads, off; one module lays them out for both.
3. One history line on every computer: the daily upkeep's events get an id made from (link, stage, day).
4. The search writes its finds (one row per job) and the moved account's daily upkeep, off.
5. After the owner's account moved: the state file, the config upload and the inbox are removed.

## Progress
- [x] 1/5 (proof: tests/unit/engine/test_hosted_rows.py @8ff9c878e)
- [x] 2/5 (proof: tests/unit/engine/test_hosted_inputs.py @644299892)
- [x] 3/5 (proof: tests/unit/stores/test_upkeep_event_ids.py)
- [ ] 4/5
- [ ] 5/5
