// Where a form's start asks whether the job's own files can be sent. lib/tailored-files.js answers, handed in when the app loads it (main.js): imported directly, it would close an import cycle.
let check = null;
/** Takes the function that answers, `(storage, url) => problem | null`, from lib/tailored-files.js when the app loads it. */
export const setFilesCheck = answer => { check = answer; };
/** -> the problem that stops this job's form ({what, state, error}), or null; null too in a process that never loaded the answer. */
export const stopFor = async (storage, url) => (check ? check(storage, url) : null);
