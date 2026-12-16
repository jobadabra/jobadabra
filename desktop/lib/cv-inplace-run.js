// Tailor CV's in-place path, between the app and lib/cv-inplace.js: is the person's own PDF editable (cv.json made from this very PDF, its
// items found on the pages), what room each text has for the tailoring prompt, and the edited PDF with what the review needs. When the file
// can't be edited the caller prints today's template instead (no second AI call). Guards: test/unit/cv/cv-inplace-run.test.js.
import fs from 'node:fs';
import * as cvlib from './cv.js';
import {itemsOf, roomOf, tailorInPlace} from './cv-inplace.js';
import {writePdf} from './pdf-edit/write.js';

// readPdf: () => read.js's view of cv.pdf (from the hidden probe window). -> {bytes, doc, room} or {why, code} when the template is used; `code` is one of CODES.
/** Why a tailored CV came from the template, as a fixed code (the flow report's reason, the record's `template`). */
export const CODES = ['no-pdf', 'not-read', 'unreadable', 'no-text', 'few-bullets', 'nothing-found', 'write-failed', 'no-reader'];
/** The codes that mean this PDF itself can't be edited: the person is told once (lib/cv-template-note.js). The others are the app's own state and pass. */
export const CANT_EDIT = ['unreadable', 'no-text', 'few-bullets', 'nothing-found'];
export async function prepare(storage, base, readPdf) {
  const file = storage.path('cv.pdf');
  if (!fs.existsSync(file)) return {why: 'no CV PDF', code: 'no-pdf'};
  if (!cvlib.readFromThisPdf(storage)) return {why: 'the CV data was not read from this PDF', code: 'not-read'};   // the import's own rule: a CV read before its record existed counts (cv.js)
  let doc;
  try { doc = await readPdf(); } catch (error) { return {why: `the PDF could not be read (${String(error.message || error).slice(0, 80)})`, code: 'unreadable'}; }
  if (!doc?.pages?.some(p => p.shows.length)) return {why: 'the PDF has no text layer', code: 'no-text'};
  const items = itemsOf(doc, base), bullets = items.filter(i => i.kind === 'bullet');
  const found = bullets.filter(i => i.shows).length;
  // Enough of the CV must be on the page, or the tailoring would change nothing: the summary (one of its paragraphs), or most bullets.
  if (!items.some(i => i.kind === 'summary' && i.shows) && (!found || found < bullets.length * 0.6)) {
    return bullets.length ? {why: `only ${found} of ${bullets.length} bullets found on the page`, code: 'few-bullets'} : {why: 'nothing found on the page to edit', code: 'nothing-found'};
  }
  return {bytes: fs.readFileSync(file), doc, room: roomOf(items)};
}

// own: what prepare returned. applied: cvlib.applyTailoring's {cv, review, warnings}. fonts: fonts.js options (cacheDir).
// -> {pdf, warnings, review, inPlace: {boxes, pages, changed, kept, fonts}}, or {why} when writing failed (the template is used).
export async function make(own, base, applied, fonts = {}) {
  try {
    const result = await tailorInPlace(own.doc, base, applied.review, fonts);
    const pdf = Buffer.from(await writePdf(own.bytes, own.doc, result.plan, {embeds: result.embeds}));
    // no drops in the person's own design: a bullet the answer left out is back on the page, so the review lists none as removed
    const review = structuredClone(applied.review);
    for (const job of review.jobs || []) for (const role of job.roles || []) if (role.dropped?.length) role.dropped = [];
    const warnings = [...new Set([...applied.warnings.filter(w => !/bullets were left out/.test(w)), ...result.warnings])];
    for (const f of result.found) warnings.push(`Letters ${f.letters} come from ${f.from === 'installed' ? 'the same font on this computer' : f.from === 'download' ? 'the same free font, downloaded' : 'a free font of the same width'}`);
    return {pdf, warnings, review, inPlace: {boxes: result.boxes, pages: own.doc.pages.map(p => ({width: p.width, height: p.height})), changed: result.changed, kept: result.kept, fonts: result.found}};
  } catch (error) {
    return {why: String(error.message || error).slice(0, 120), code: 'write-failed'};
  }
}
