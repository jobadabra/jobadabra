"""A filter on a select choice the database does not have yet: Notion refuses the whole query (400) instead of finding no rows.

Why (13 Dec 2026, live test on a Notion copy): before its first Submit, Full automation asks for events of the kind "Background submit reserved". Notion adds that choice only when the
first such event is written, so it answered 'select option "..." not found for property "Kind"' every time and nothing could ever be sent. No row can have a choice that does not exist:
that part of the filter finds nothing, and the rest of the filter is asked as it is. Guard: tests/unit/notion/test_unknown_option.py.
"""
import re
import urllib.error

_REFUSED = re.compile(r'(?:select|status|multi_select) option "(?P<option>.*)" not found for property "(?P<column>[^"]*)"')


def refused(error):
    """-> (column, option) when Notion refused a query for a choice it does not know, else None."""
    if getattr(error, 'code', None) != 400:
        return None
    found = _REFUSED.search(str(getattr(error, 'msg', '') or error))
    return (found['column'], found['option']) if found else None


def without(filter_, column, option):
    """The filter with the conditions "`column` is `option`" taken as finding nothing. -> the filter left, or None when it can find no row at all."""
    if 'and' in filter_:
        parts = [without(part, column, option) for part in filter_['and']]
        return None if None in parts else {'and': parts}
    if 'or' in filter_:
        parts = [part for part in (without(part, column, option) for part in filter_['or']) if part is not None]
        return {'or': parts} if parts else None
    asks = next((value for key, value in filter_.items() if key != 'property' and isinstance(value, dict)), {})
    return None if filter_.get('property') == column and option in (asks.get('equals'), asks.get('contains')) else filter_


def asked(send, body):
    """Sends a query; a choice Notion does not know is taken out of `body`'s filter and the rest asked again. Each turn the filter gets smaller, so it ends. -> Notion's answer, no rows when nothing is left to ask."""
    while True:
        try:
            return send()
        except urllib.error.HTTPError as error:
            unknown, filter_ = refused(error), body.get('filter')
            if not unknown or not filter_:
                raise
            left = without(filter_, *unknown)
            if left == filter_:
                raise   # a condition this cannot take out: never sent again unchanged
            if left is None:
                return {'results': [], 'has_more': False}
            body['filter'] = left
