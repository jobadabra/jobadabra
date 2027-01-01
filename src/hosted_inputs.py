"""What the search on our server reads of the person on an account that moved to our database: the shape the config upload sends, from the account's rows, and
nothing from the upload (off with SEARCH_STORE unset). Guard: tests/unit/engine/test_hosted_inputs.py."""


class NoProfile(RuntimeError):
    """A moved account with no Profile row: the run ends with this as its reason."""


def _row(records, table, name):
    """The data of row `name` of `table` in {table: {id: (rev, data)}}, or {}."""
    found = records.get(table, {}).get(name)
    return found[1] if found and isinstance(found[1], dict) else {}


def given(records):
    """-> {search, profile, cv, boards} from a moved account's rows; a missing search or boards row is empty. Raises NoProfile: an old upload never stands in.
    `cv` is empty as in the upload (desktop/lib/hosted-search.js sends ''): the search scores against the Profile and no CV leaves the Mac for it."""
    profile = str(_row(records, 'texts', 'profile').get('markdown') or '')
    if not profile.strip():
        raise NoProfile('your account has moved to our database, but there is no Profile in it')
    return {'search': _row(records, 'settings', 'search'), 'profile': profile, 'cv': '', 'boards': _row(records, 'settings', 'boards').get('boards') or []}
