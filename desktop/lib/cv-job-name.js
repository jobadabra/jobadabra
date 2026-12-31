// A tailored CV's place on its job: the name it is kept under, and the note that the job has had it, so a removed one stays removed.
import fs from 'node:fs';

/** The name (the store makes it safe for the file system, src/stores/sqlite_rows.py file_name). */
export const jobCvName = job => `CV · ${job.company} · ${job.title}.pdf`.replace(/[/\\:]/g, '-');

// The note sits in the tailored CV's own record (beside its PDF), so it is never apart from the CV it speaks of.
const recordFile = pdfFile => pdfFile.replace(/\.pdf$/, '.json');
const read = pdfFile => { try { return JSON.parse(fs.readFileSync(recordFile(pdfFile), 'utf8')); } catch { return null; } };

/** Whether the tailored CV at `pdfFile` was already added to its job, or the job was seen with it. */
export const hasHadCv = pdfFile => read(pdfFile)?.onJob === true;

/** Notes it. A note that cannot be written never fails the CV. */
export function noteHadCv(pdfFile) {
  try {
    const record = read(pdfFile);
    if (!record || record.onJob) return;
    fs.writeFileSync(`${recordFile(pdfFile)}.part`, JSON.stringify({...record, onJob: true}, null, 2) + '\n', {mode: 0o600});
    fs.renameSync(`${recordFile(pdfFile)}.part`, recordFile(pdfFile));
  } catch { /* the next open may add the CV once more */ }
}
