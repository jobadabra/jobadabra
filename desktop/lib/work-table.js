// The person's one work-eligibility table as the form filler reads it (app-core/src/work-answer.js): Nationality and the zone rows of Your details, as country codes. Older free lines are never read.
// A table that cannot be read is null, so the question is asked of the person. Guarded by test/unit/main/work-table.test.js.
import * as sections from './profile-sections.js';
import {splitPermit} from '../renderer/question-values.js';
import {countryCode, eligibilityOf, zoneOfLabel} from '../renderer/work-eligibility.js';

/** Work eligibility lines ({label, value, kind?}) -> {nationality: [codes], rows: [{codes, status}]}; a row without one of the three statuses is left out. */
export function tableOf(lines) {
  const {nationality, rows} = eligibilityOf(lines || []);
  return {nationality: (nationality || []).map(countryCode).filter(Boolean),
    rows: rows.map(row => ({codes: zoneOfLabel(row.label)?.codes || [], status: splitPermit(row.value).status})).filter(row => row.codes.length && row.status)};
}

/** The table of the Profile saved in `storage` (Your details → Work eligibility). -> null when it cannot be read, so the person is asked. */
export async function workTable(storage) {
  try { return tableOf((await sections.read(storage)).eligibility); }
  catch { return null; }
}
