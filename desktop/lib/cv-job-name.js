// A tailored CV's place on its job: the name it is kept under, and the note that the job has had it, so a removed one stays removed.
import fs from 'node:fs';

/** The name (the store makes it safe for the file system, src/stores/sqlite_rows.py file_name). */
export const jobCvName = job => `CV · ${job.company} · ${job.title}.pdf`.replace(/[/\\:]/g, '-');

const NOTES = 'cv-on-job.json', KEPT = 2000;
const keyOf = job => `${job.code}|${job.url}`;
const notes = storage => { try { return JSON.parse(fs.readFileSync(storage.path(NOTES), 'utf8')); } catch { return []; } };

/** Whether `job`'s tailored CV was already added to it, or the job was seen with a CV. */
export const hasHadCv = (storage, job) => notes(storage).includes(keyOf(job));

/** Notes it. A note that cannot be written never fails the CV. */
export function noteHadCv(storage, job) {
  try {
    if (!hasHadCv(storage, job)) fs.writeFileSync(storage.path(NOTES), JSON.stringify([...notes(storage), keyOf(job)].slice(-KEPT)));
  } catch { /* the next open may add the CV once more */ }
}
