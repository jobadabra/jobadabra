// The person's one work-eligibility table as the form filler reads it (app-core/src/work-answer.js): Nationality and the zone rows of Your details, as country codes. Older free lines are never read.
// Pure; lib/base-facts.js reads and writes the Profile's lines. Guarded by test/unit/main/work-table.test.js.
import {splitPermit} from '../renderer/question-values.js';
import {codesOf, countryCode, eligibilityOf, isCountryRow, nameOfCode} from '../renderer/work-eligibility.js';

/** Work eligibility lines ({label, value, kind?}) -> {nationality: [codes], rows: [{codes, status}]}; a row without one of the three statuses is left out. */
export function tableOf(lines) {
  const {nationality, rows} = eligibilityOf(lines || []);
  return {nationality: (nationality || []).map(countryCode).filter(Boolean),
    rows: rows.map(row => ({codes: codesOf(row.label), status: splitPermit(row.value).status})).filter(row => row.codes.length && row.status)};
}
