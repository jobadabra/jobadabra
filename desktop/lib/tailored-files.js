// The CV and cover letter made for one job: whether their files can still go to its form, printed again when that gives the same document, else why the form is stopped. Never the general ones instead.
// Why (1 Jan 2027): a tailored PDF missing on disk (a new Mac, restored data) sent the general CV, with no word to the person. Guard: test/unit/cv/tailored-files.test.js.
import fs from 'node:fs';
import {osText} from '../i18n/platform.js';
import * as contactDetails from './contact.js';
import * as letters from './cover-letter.js';
import * as cv from './cv.js';
import {setFilesCheck} from './files-check.js';
import * as jobLetter from './job-letter.js';
import {log} from './log.js';
import {letterPdf} from './prepare-letter.js';
import {writePrivate} from './private-file.js';

const SAY = {
  cv: {gone: platform => osText('The CV made for this job is no longer on this Mac. Make it again in the job’s Documents, then apply.', platform),
    unreadable: () => 'The CV made for this job could not be read just now. Try again.'},
  letter: {gone: platform => osText('The cover letter made for this job is no longer on this Mac. Make it again in the job’s Documents, then apply.', platform),
    unreadable: () => 'The cover letter made for this job could not be read just now. Try again.'},
};

// Only a file that is not there is 'gone'; a disk, sync or permission trouble is 'unreadable' and worth another try.
const stateOf = (file, read) => { try { read(file); return 'ok'; } catch (error) { return error?.code === 'ENOENT' ? 'gone' : 'unreadable'; } };

let printer = null;
/** This computer's PDF printer (lib/cv-windows.js printPdf), given once its window maker exists. */
export function setPrinter(printPdf) { printer = printPdf; }

/** -> null (nothing was made for this job, or all of it can be read) | {what: 'cv' | 'letter', state: 'gone' | 'unreadable', record, error} */
export function tailoredProblem(storage, url, {read = file => fs.readFileSync(file), platform = process.platform} = {}) {
  if (!url) return null;
  const problem = (what, state, record) => ({what, state, record, error: SAY[what][state](platform)});
  let record;
  try { record = cv.recordFor(storage, url); } catch { return problem('cv', 'unreadable', null); }
  if (!record) return null;
  const code = record.job.code;
  const own = stateOf(cv.pdfPath(storage, code), read);
  if (own !== 'ok') return problem('cv', own, record);
  const letter = jobLetter.load(storage, code);
  if (!letter?.text?.trim() || letters.hasGap(letter.text)) return null;   // no finished letter of its own: the general one, as before
  const state = stateOf(jobLetter.pdfPath(storage, code), read);
  return state === 'ok' ? null : problem('letter', state, record);
}

// Printed again only when the record says everything on the page: a letter's text, or a template CV in the plain design. The person's own design file and the pictures
// of a rich one are shared by every job and may have changed or gone since; an edited copy of their own PDF or Word file cannot be promised the same.
const drawsNoPicture = page => { try { return !fs.readFileSync(page, 'utf8').includes('<img'); } catch { return false; } };   // a page that cannot be read is not known to be plain
const plain = (storage, drawn, page) => drawn.look !== 'rich' && !cv.style(storage) && drawsNoPicture(page);
async function printAgain(storage, {what, record}, printPdf) {
  const code = record.job.code;
  if (what === 'letter') {
    const pdf = await letterPdf(storage, {code, text: jobLetter.load(storage, code).text, contact: await contactDetails.read(storage), printPdf});
    if (!pdf?.length) return false;   // an empty file would read as the letter
    writePrivate(jobLetter.pdfPath(storage, code), pdf);
    return true;
  }
  if (!record.template || record.inPlace || !record.cv) return false;
  const page = cv.writeHtml(storage, record.cv, `${record.job.code}.html`);
  if (!plain(storage, record.cv, page)) return false;
  const printed = await printPdf(page);
  if (printed.overflow?.length || !printed.pdf?.length) return false;
  writePrivate(cv.pdfPath(storage, code), printed.pdf);
  return true;
}

/** tailoredProblem, after printing again what can be. -> the problem that still stops this job's form, or null. */
export async function stopFor(storage, url, {printPdf = printer, read, platform} = {}) {
  const look = () => tailoredProblem(storage, url, {...(read ? {read} : {}), ...(platform ? {platform} : {})});
  for (let turn = 0, problem = look(); ; turn++, problem = look()) {   // twice: a CV and then its letter
    if (!problem) return null;
    if (problem.state !== 'gone' || !printPdf || turn > 1) return problem;
    let made = false;
    try { made = await printAgain(storage, problem, printPdf); } catch (error) { log('apply', 'a job’s file could not be printed again', {what: problem.what, error: String(error?.message || error).slice(0, 80)}); }
    if (!made) return problem;
    log('apply', 'a job’s missing file was printed again from its record', {what: problem.what});
  }
}
setFilesCheck(stopFor);   // what apply.js and server-contact.js ask through lib/files-check.js
