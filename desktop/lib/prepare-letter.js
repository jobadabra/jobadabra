// Writing a job's cover letter and drawing it as a PDF, the part the Mac and our servers share (the tailored CV is lib/prepare-cv.js).
// It reads no job store; the caller saves and attaches. Spec: docs/superpowers/specs/2026-12-30-server-prepares-design.md.
import fs from 'node:fs';
import path from 'node:path';
import * as cvlib from './cv.js';
import * as jobLetter from './job-letter.js';
import {writePrivate} from './private-file.js';

/** The name a letter is signed with, from the contact details. */
export const signerName = contact => contact.full_name || [contact.first_name, contact.last_name].filter(Boolean).join(' ');

/** The cover letter's record for one job: the kit's letter, else drafted from the tailored CV. about: the About you bundle, read by the drafting when null. */
export async function letterRecord(storage, {job, cv, kitLetter = '', about = null, feedback = '', previous = '', name = '', apiKey, client}) {
  const made = await jobLetter.draft(storage, {job, cv, kitLetter, about, feedback, previous, name, apiKey, client});
  return {job: {code: job.code, title: job.title, company: job.company, url: job.url}, text: made.text, source: made.source, createdAt: new Date().toISOString(),
    model: made.model, usd: made.usd, tokens: made.tokens, warnings: made.warnings};
}

/** A letter's text as a PDF in the CV's design. -> the PDF's bytes. */
export async function letterPdf(storage, {code, text, contact, printPdf}) {
  fs.mkdirSync(jobLetter.dir(storage), {recursive: true});
  const page = path.join(jobLetter.dir(storage), `${String(code).replace(/[^a-z0-9]/gi, '')}.html`);
  writePrivate(page, jobLetter.html(storage, text, contact, cvlib.baseCv(storage)));
  const printed = await printPdf(page);
  fs.rmSync(page, {force: true});
  return printed.pdf;
}
