// Making a job's tailored CV from what is already read (the CV, the posting, the facts about the person): the part the Mac and our servers share; the letter is lib/prepare-letter.js.
// It reads no job store and keeps nothing; the caller saves, tells the person and picks up errors. Spec: docs/superpowers/specs/2026-12-30-server-prepares-design.md.
import * as cvlib from './cv.js';
import {currentDocx} from './cv-docx.js';
import {makeDocx} from './cv-docx-tailor.js';
import * as inPlace from './cv-inplace-run.js';
import {log as appLog} from './log.js';
import {findOffice} from './office.js';
import {wishOf} from './tailor-feedback.js';

/** The person's own file with the tailored text in it: a Word CV's own .docx edited and drawn again (lib/cv-docx-tailor.js); else, or when that fails, its PDF edited in place. */
async function editOwnFile(storage, {code, own, base, applied, draw: {readCvPdf, renderDocx}}) {
  const docx = renderDocx && currentDocx(storage);
  const word = docx ? await makeDocx(storage, docx, applied, base, {readPdf: readCvPdf, renderDocx, soffice: findOffice(storage.path('office'))}) : null;
  if (word?.why) appLog('cv', 'Word CV not edited, its PDF is', {code, why: word.why});
  return word && !word.why ? word : inPlace.make(own, base, applied, {cacheDir: storage.path('fonts')});
}

/**
 * The tailored CV for one job. job: the posting; base: the main CV with the bank's extra bullets; known: the facts a claim may rest on; about: the About you bundle;
 * draw: {printPdf, readCvPdf, renderDocx} (this computer's windows, or a headless browser); spent: USD already paid on the way; flow: the Flow health steps.
 * -> {record, pdf, cost (USD, unrounded), template ('' or why the template was used), anew (the job needs a whole new score)}. Throws what the AI or the printing throws.
 */
export async function tailoredCv(storage, {code, job, base, known, about, request = {}, key, client: ai, draw, flow, spent = 0}) {
  const {printPdf, readCvPdf} = draw;
  let cost = spent;
  // The person's own PDF edited in place when it can be (same design, fonts and pages); otherwise today's template.
  const own = readCvPdf ? await inPlace.prepare(storage, base, readCvPdf) : {why: 'no PDF reader', code: 'no-reader'};
  if (own.why) appLog('cv', 'tailored CV from the template', {code, why: own.why});
  let template = own.why ? own.code : '';   // why this CV comes from the template (cv-inplace-run CODES): the record keeps it, the flow report counts it
  // request: what the person asked of this CV (Documents → "Tell the AI what to change"). Their words reach the AI inside the same limits: the checks below (applyTailoring) hold either way.
  const wish = wishOf(request);
  let feedback = wish.asked, result, applied, printed, edited = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    flow.step('write');
    const answer = await cvlib.tailor(storage, job, key, {client: ai, feedback, base, room: own.room, about});   // Why (owner, 28 Oct 2026, About you D1c): the prompt takes the About you bundle, not the whole Profile (salary stays out)
    cost += answer.usd;
    result = answer.result;
    flow.step('check');
    applied = cvlib.applyTailoring(base, result, known);
    flow.step('print');
    if (own.doc) {
      edited = await editOwnFile(storage, {code, own, base, applied, draw});
      if (!edited.why) { applied = {...applied, warnings: edited.warnings, review: edited.review}; printed = {pdf: edited.pdf, overflow: []}; template = ''; break; }
      appLog('cv', 'tailored CV from the template', {code, why: edited.why});
      template = edited.code || 'write-failed';
      edited = null;
    }
    printed = await printPdf(cvlib.writeHtml(storage, applied.cv, `${code}.html`));
    if (!printed.overflow.length) break;
    feedback = `${wish.again}Your last version didn't fit on page ${printed.overflow.join(', ')}: make the bullets on that page shorter or drop one, so it fits.`;
    if (attempt === 1) applied.warnings.push(`Page ${printed.overflow.join(', ')} is too full and its end is cut off: tailor again, or shorten it by hand.`);
  }
  const record = {job: {code, title: job.title, company: job.company, url: job.url}, createdAt: new Date().toISOString(),
    model: cvlib.MODEL, usd: Math.round(cost * 100) / 100, changes: result.changes, warnings: applied.warnings, cv: applied.cv, review: applied.review, result, ...wish.kept,
    ...(edited ? {inPlace: edited.inPlace} : {}), ...(template ? {template} : {})};
  return {record, pdf: printed.pdf, cost, template, anew: wish.anew};
}
