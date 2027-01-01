"""A date from any source as a real ISO day or nothing: feeds and pages send ISO timestamps, e-mail-style dates (RSS) or free text."""
from datetime import datetime
from email.utils import parsedate_to_datetime


def iso_day(value):
    """'YYYY-MM-DD' from an ISO day or timestamp, or from "Wed, 11 Nov 2026 09:00:00 +0100"; '' for anything that is not a real day.
    Why (1 Jan 2027, JOBADABRA-APP-7P): a Teamtailor pubDate cut to ten characters ("Wed, 11 No") made Notion refuse the whole application."""
    text = str(value or '').strip()
    try:
        if len(text) >= 10 and datetime.strptime(text[:10], '%Y-%m-%d'):
            return text[:10]
    except ValueError:
        pass
    try:
        return parsedate_to_datetime(text).date().isoformat()
    except (TypeError, ValueError, IndexError, OverflowError):
        return ''


def readable(value):
    """`value` as it is when it begins with its ISO day (a timestamp stays whole), its day when it is written another way, '' when unreadable."""
    text = str(value or '')
    day = iso_day(text)
    return text if day and text.startswith(day) else day
