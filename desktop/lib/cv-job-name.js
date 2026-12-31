// The name a tailored CV is kept under on its job (the store makes it safe for the file system, src/stores/sqlite_rows.py file_name).
export const jobCvName = job => `CV · ${job.company} · ${job.title}.pdf`.replace(/[/\\:]/g, '-');
