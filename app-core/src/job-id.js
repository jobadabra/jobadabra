// A job's id read from its address's query string on any host: a value matched only WHOLE (a query value or path segment), and only one tracked job alone carries (never a substring).
// Why (19 Dec 2026, owner's retest via 27: a reopened form on the employer's own careers page, its job id in the query, missed its row and its kit waited for whole job-list reads;
// Claude's review on #4931: a loose substring match would let a tracking value such as `?ts=1734567890` pick another job's kit; Codex on #4931: a campaign id two jobs share
// is no identity, and that is told by the tracked jobs, never by a list of parameter names). Guard: app-core/test/job-id.test.js.
const ID = /^(\d{6,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const partsOf = url => { try { const parsed = new URL(url); return [...parsed.searchParams.values(), ...parsed.pathname.split('/')]; } catch { return []; } };
/** The id-shaped query values of an address (6+ digits or a UUID), in order; [] for none or an address that does not parse. */
export const queryIdsOf = url => { try { return [...new URL(url).searchParams.values()].filter(value => ID.test(value)); } catch { return []; } };
/** Whether `other` carries one of `url`'s query ids as a whole query value or path segment: the same job. False when `url` has none. */
export const sameQueryId = (url, other) => { const ids = queryIdsOf(url), parts = new Set(partsOf(other)); return ids.some(id => parts.has(id)); };
/** Whether two addresses spell one job, whichever of them holds the id in its query and the other in its path. False when neither has an id in its query. */
export const sameJobId = (one, other) => sameQueryId(one, other) || sameQueryId(other, one);
/**
 * The one of `items` (tracked jobs; `urlOf(item)` its address) that `url`'s query ids name, else null. A value more than one item carries is shared (a campaign or referral id) and
 * names none; the values only one item carries must all name the same item. No id, no unshared value, or two values naming two items: null.
 */
export function byQueryId(items, url, urlOf = item => item?.url) {
  const list = items || [], named = new Set();
  for (const id of queryIdsOf(url)) {
    const holders = list.filter(item => partsOf(urlOf(item)).includes(id));
    if (holders.length === 1) named.add(holders[0]);
  }
  return named.size === 1 ? [...named][0] : null;
}
/**
 * The store's answers to one query per query id of `url` (`answers[n]`: {results, has_more} for queryIdsOf(url)[n], asked with page size 2) -> the one row they name, else null.
 * An id names a row when the answer holds exactly that row and the row carries the id whole; two rows or more means a shared value. All naming ids must name the same row.
 * Why (Claude's review on #4931): one capped query over every id let rows sharing a campaign id crowd the job's own row out of the answer.
 */
export function oneNamedRow(answers, url, urlOf = row => row?.url) {
  const named = new Map();
  queryIdsOf(url).slice(0, answers.length).forEach((id, n) => {
    const rows = answers[n]?.results || [];
    if (rows.length === 1 && !answers[n].has_more && partsOf(urlOf(rows[0])).includes(id)) named.set(rows[0].id ?? rows[0], rows[0]);
  });
  return named.size === 1 ? [...named.values()][0] : null;
}
