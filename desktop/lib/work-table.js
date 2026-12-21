// The person's one work-eligibility table as the form filler reads it (app-core/src/work-answer.js): Nationality and the zone rows of Your details, as country codes. Older free lines are never read.
// A table that cannot be read is null, so the question is asked of the person. Guarded by test/unit/main/work-table.test.js.
import * as sections from './profile-sections.js';
import {splitPermit} from '../renderer/question-values.js';
import {codesOf, countryCode, eligibilityOf, isCountryRow, nameOfCode} from '../renderer/work-eligibility.js';

/** Work eligibility lines ({label, value, kind?}) -> {nationality: [codes], rows: [{codes, status}]}; a row without one of the three statuses is left out. */
export function tableOf(lines) {
  const {nationality, rows} = eligibilityOf(lines || []);
  return {nationality: (nationality || []).map(countryCode).filter(Boolean),
    rows: rows.map(row => ({codes: codesOf(row.label), status: splitPermit(row.value).status})).filter(row => row.codes.length && row.status)};
}

/** The table of the Profile saved in `storage` (Your details → Work eligibility). -> null when it cannot be read, so the person is asked. */
export async function workTable(storage) {
  try { return tableOf((await sections.read(storage)).eligibility); }
  catch { return null; }
}

/**
 * A form asked about these countries (ISO codes) and the table has no word on them: each one outside the zones gets its own unanswered row in Your details, asked once and kept
 * (owner, 21 Dec 2026). -> how many rows were added; a failed read or write adds none and the next form asks again.
 */
export async function askCountries(storage, codes) {
  try {
    const lines = (await sections.read(storage)).eligibility || [], have = new Set(lines.map(line => String(line.label).trim().toLowerCase()));
    const names = [...new Set((codes || []).map(nameOfCode))].filter(name => isCountryRow(name) && !have.has(name.toLowerCase()));
    if (names.length) await sections.save(storage, 'eligibility', [...lines, ...names.map(label => ({label, value: '❓', kind: 'per_country'}))]);
    return names.length;
  } catch { return 0; }
}
