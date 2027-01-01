# The cloud search on the account's database

Piece 5 of the one-database plan (1 Jan 2027): the search on our server reads and writes the account's database, with no state file and no config upload. Off until
`SEARCH_STORE=database` is set; that waits for the owner's privacy question and for the account to have moved.

## PRs
1. Memory and records as rows (`src/hosted_rows.py`, `src/hosted_database.py`), off.
2. Settings and profile read from the same rows Server applying reads, off; one module lays them out for both.
3. After the owner's account moved: the state file, the config upload and the inbox are removed.

## Progress
- [x] 1/3 (proof: tests/unit/engine/test_hosted_rows.py)
- [ ] 2/3
- [ ] 3/3
