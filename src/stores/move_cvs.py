"""The move's tailored CVs (move.py): Notion holds each on its job's row, in the column 'Tailored CV'. One made on another computer is nowhere else.

A file this folder does not hold is put where the app looks for a job's own CV (desktop/lib/cv.js: cv/tailored/<job code>), so that "📄 Tailored CV" finds it; one that
cannot take that place (the job has another there, no address, not a PDF) is kept with the CV's other versions. Own.copy then sends and compares it like every file.
"""
import hashlib
import urllib.request


def bring(table, reading, own):
    """For each job of `reading`: its column's files into `own`. What cannot come is named in `reading.left`, never passed over."""
    if not hasattr(table, 'tailored'):
        return
    have = own.cv_prints() if own else set()
    for row in reading.jobs:
        for app_id in reading.made_of[row['id']]:
            files = table.tailored(app_id)
            if not files:
                continue
            known = (reading.known.get(app_id) or reading.known.now.get(app_id, {})).get('cv')
            if known and set(known) <= have:
                continue   # unchanged since it was fetched, and here
            prints, whole = [], True
            for name, url in files:
                try:
                    if not own:
                        raise LookupError('no folder of its own')
                    with urllib.request.urlopen(url, timeout=60) as response:
                        data = response.read()
                    if not data:
                        raise ValueError('empty')
                    prints.append(hashlib.sha256(data).hexdigest())
                    if prints[-1] not in have:
                        if not own.tailored(row, name, data):
                            reading.left.append({'where': 'applications', 'kind': 'cv_version', 'what': f"{_job(row)}: a second CV, kept with the CV's other versions"})
                        have.add(prints[-1])
                except (OSError, ValueError, LookupError):
                    whole = False
                    reading.left.append({'where': 'applications', 'kind': 'cv_not_fetched', 'what': f"{_job(row)}: its tailored CV could not be fetched, it stays in Notion"})
            if whole:
                reading.known.keep(app_id, cv=prints)


def _job(row):
    return ' · '.join(filter(None, (row.get('company'), row.get('title')))) or row['id']
