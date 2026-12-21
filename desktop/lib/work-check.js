// The form check reads a right-to-work question against the same table as the fill (app-core/src/work-answer.js), for the country the question names or, when it names none, the job's own
// as the search already placed it (data/geo.json, src/geo.py: no new AI call; owner's go via coordinator 27, 21 Dec 2026). What it cannot tell is left to the check as before.
// Guarded by test/unit/main/work-check.test.js.
import {fromTable} from '../shared/app-core/work-answer.js';
import {askCountries, workTable} from './base-facts.js';
import {matchAt} from './store/extension-store.js';
import {ZONES, isCountryRow, nameOfCode} from '../renderer/work-eligibility.js';

const placeKey = text => String(text || '').toLowerCase().split(/\s+/).filter(Boolean).join(' ').slice(0, 200);   // src/geo.py norm: one key for one place

/** The country code the search placed this location in, '' when it has not. */
function placedIn(storage, location) {
  try { return JSON.parse(storage.readText('data/geo.json') || '{}')[placeKey(location)]?.cc || ''; }
  catch { return ''; }
}

/**
 * For one read job: -> (verdict) => 'covered' (the table answers it) | {missing: the row the person must fill} | null (cannot tell: the check goes on as before).
 * `verdict`: lib/question-reuse.js {asks, country: an ISO code, '' for the job's own}. A permit row is left to the fill, which knows the search places. A country outside the zones gets its
 * row added (lib/base-facts.js askCountries), so it can be answered. Never throws.
 */
export async function permitCheck(storage, url, {table, locationOf = async at => (await matchAt(storage, at))?.location} = {}) {
  const held = table !== undefined ? table : await workTable(storage);
  const own = placedIn(storage, await locationOf(url).catch(() => ''));
  const said = verdict => {
    if (!held || !verdict?.asks || typeof verdict.country !== 'string') return null;   // an older verdict does not say whose country it is
    const code = (verdict.country || own).toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) return null;
    if (fromTable({asks: verdict.asks, countries: [code], searched: false}, held) !== null) return 'covered';
    if ((held.rows || []).some(row => row.codes.includes(code)) || (held.nationality || []).includes(code)) return null;
    const zone = ZONES.find(each => each.codes.includes(code))?.label, name = nameOfCode(code);
    if (!zone && !isCountryRow(name)) return null;
    if (!zone) void askCountries(storage, [code]);
    return {missing: zone || name};
  };
  return said;
}
