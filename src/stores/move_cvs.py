"""The move's tailored CVs (move.py): Notion holds each on its job's row, in the column 'Tailored CV'. One made on another computer is nowhere else.

A file this folder does not hold is put where the app looks for a job's own CV (desktop/lib/cv.js: cv/tailored/<job code>), so that "📄 Tailored CV" finds it; one that
cannot take that place (the job has another there, no address, not a PDF) is kept with the CV's other versions. Own.copy then sends and compares it like every file.
"""
import hashlib
import http.client
import urllib.request


def bring(table, reading, own):
    """For each job of `reading`: its column's files into `own`. What cannot come is named in `reading.left`, never passed over."""
    if not hasattr(table, 'tailored'):
        return
    have = own.cv_prints() if own else set()
    reading.report('cvs', 0, 0, reading=True)   # named before the first request
    for at_job, row in enumerate(reading.jobs, 1):
        for app_id in reading.made_of[row['id']]:
            files = table.tailored(app_id)
            if not files:
                continue
            seen = reading.known.get(app_id) or reading.known.now.get(app_id, {})
            known, mine = seen.get('cv'), own.cv_print(row) if own else ''
            if known and set(known) <= have and mine == seen.get('own_cv'):
                _name_versions(reading, row, set(known) - {mine})
                continue   # unchanged since it was fetched, here, and this job's own place holds what it held then
            prints, whole = [], True
            for at, (name, url) in enumerate(files):
                try:
                    if not own:
                        raise LookupError('no folder of its own')
                    try:
                        data = _fetch(url)
                    except (OSError, http.client.HTTPException):   # Notion's address runs out after an hour, and a long move may get here later than that: the row is asked once more
                        data = _fetch(table.tailored(app_id, fresh=True)[at][1])
                    prints.append(hashlib.sha256(data).hexdigest())
                    if prints[-1] != mine:   # not by content alone: two jobs may have the same file, and each needs it in its own place
                        if own.tailored(row, name, data):
                            mine = prints[-1]
                        have.add(prints[-1])
                except (OSError, http.client.HTTPException, ValueError, LookupError):
                    whole = False
                    reading.left.append({'where': 'applications', 'kind': 'cv_not_fetched', 'what': f"{_job(row)}: its tailored CV could not be fetched, it stays in Notion"})
            if whole:
                reading.known.keep(app_id, cv=prints, own_cv=mine)
            _name_versions(reading, row, set(prints) - {mine})
        reading.report('cvs', at_job, len(reading.jobs), reading=True)


def _name_versions(reading, row, prints):
    """Said from what the folder holds, not from what this round did: the last round fetches nothing and must still name them."""
    reading.left += [{'where': 'applications', 'kind': 'cv_version', 'what': f"{_job(row)}: a second CV, kept with the CV's other versions"} for _ in prints]


def _fetch(url):
    if not url.lower().startswith('https://'):   # urlopen would read file:// and ftp:// too
        raise ValueError('not an https address')
    with urllib.request.urlopen(url, timeout=60) as response:
        data = response.read()
    if not data:
        raise ValueError('empty')
    return data


def _job(row):
    return ' · '.join(filter(None, (row.get('company'), row.get('title')))) or row['id']
