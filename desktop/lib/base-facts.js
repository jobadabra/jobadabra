// The facts of Your details that have a value (contact lines and the three sections), as [{label, value}]: what a form question can be answered from
// (owner, 17 Oct 2026: base facts are never asked again). The AI sees the labels only (lib/question-reuse.js); a fact with no value is not listed, so
// a question about it is still asked. A Your details line still asked (a ❓) is listed with value '' (owner, 18 Oct 2026, "Ask once"): the AI maps a form
// question to it, and the question is then asked once, as that Your details item, scored by it (renderer/question-filter.js). The AI sees labels only.
// Guarded by test/unit/main/question-base-facts.test.js and test/unit/main/queue-score.test.js.
import * as contact from './contact.js';
import * as sections from './profile-sections.js';
import {CATALOG} from './fact-catalog.js';
import * as missing from './missing-facts.js';
import {tableOf} from './work-table.js';
import {eligibilityOf, isCountryRow, nameOfCode} from '../renderer/work-eligibility.js';

export async function factsOf(storage, fetcher) {
  const [details, extra] = await Promise.all([contact.read(storage, fetcher).catch(() => ({})), sections.read(storage, fetcher).catch(() => ({}))]);
  const own = Object.entries(contact.LABELS).filter(([key]) => details[key]).map(([key, label]) => ({label, value: details[key]}));
  // A salary confirmed in the readiness drawer writes back to the section that supplied it.
  const located = Object.entries(extra).flatMap(([home, lines]) => lines.map(line => line.kind === 'salary' ? {...line, home} : line));
  // Why (#2322 review, #4897): keep older eligibility facts until Save folds them. For an answered salary, carry its section through
  // the same flattening so the drawer can confirm the original Profile line.
  const lines = located.map(item => (/^❓/.test(String(item.value || '').trim()) ? {label: item.label, value: ''} : item)).filter(item => item.value || item.label);
  // Why (28 Oct 2026, owner, #2322): a zone the nationality opens is a fact ("Yes, freely"), so a form question about it is answered, never asked.
  const concluded = eligibilityOf(extra.eligibility || []).rows.filter(row => row.from === 'nationality').map(row => ({label: row.label, value: row.value, kind: 'per_country'}));
  lines.push(...concluded);
  const gone = missing.listed(storage, [...own, ...lines].map(item => item.label));   // the facts of the catalogue nothing holds: asked once, as their own item (lib/missing-facts.js)
  return [...own, ...lines.filter(item => item.value), ...lines.filter(item => !item.value), ...gone].filter((item, at, all) => all.findIndex(each => each.label === item.label) === at);
}

/**
 * Writes what the person typed on a form (`value`) as the fact `label` of Your details, only while that fact has no answer: one they gave is never changed here.
 * Never a right to work: the table is its one place (owner, 21 Dec 2026). -> true when written.
 * Why (23 Dec 2026): a form's "notice period" typed at Submit is a fact's, so it was not learned, and with the fact still empty it was kept nowhere and asked again.
 */
export async function fillFact(storage, label, value, fetcher) {
  const found = await sections.read(storage, fetcher), is = line => String(line.label).trim().toLowerCase() === String(label).trim().toLowerCase();
  const home = Object.keys(found).find(each => (found[each] || []).some(is)) || CATALOG.find(is)?.home;
  if (!home || home === 'eligibility') return false;
  const lines = found[home] || [], line = lines.find(is);
  if (line && line.value && !/^❓/.test(String(line.value).trim())) return false;
  await sections.save(storage, home, line ? lines.map(each => (each === line ? {...each, value} : each)) : [...lines, {label, value}], fetcher);
  return true;
}

/** The work-eligibility table of the Profile saved in `storage` (lib/work-table.js). -> null when it cannot be read, so the person is asked. */
export async function workTable(storage) {
  try { return tableOf((await sections.read(storage)).eligibility); }
  catch { return null; }
}

// One addition at a time per install: the section is read, then replaced line by line, so two at once saved over each other and could remove neighbouring Profile lines (Codex review on #5108).
const adding = new WeakMap();

/**
 * A form asked about these countries (ISO codes) and the table has no word on them: each one outside the zones gets its own unanswered row in Your details, asked once and kept
 * (owner, 21 Dec 2026). -> how many rows were added; a failed read or write adds none and the next form asks again.
 */
export function askCountries(storage, codes) {
  const done = (adding.get(storage) || Promise.resolve()).then(() => addRows(storage, codes));
  adding.set(storage, done);
  return done;
}

async function addRows(storage, codes) {
  try {
    const lines = (await sections.read(storage)).eligibility || [], have = new Set(lines.map(line => String(line.label).trim().toLowerCase()));
    const names = [...new Set((codes || []).map(nameOfCode))].filter(name => isCountryRow(name) && !have.has(name.toLowerCase()));
    if (names.length) await sections.save(storage, 'eligibility', [...lines, ...names.map(label => ({label, value: '❓', kind: 'per_country'}))]);
    return names.length;
  } catch { return 0; }
}
