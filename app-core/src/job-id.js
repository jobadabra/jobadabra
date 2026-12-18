// A job's id read from its address's query string on any host, matched only as a WHOLE query value or path segment of another address, never as a substring.
// Why (19 Dec 2026, owner's retest via 27: a reopened form on the employer's own careers page, its job id in the query, missed its row and its kit waited for whole job-list reads;
// Claude's review on #4931: a loose substring match would let a tracking value such as `?ts=1734567890` pick another job's kit). Guard: app-core/test/job-id.test.js.
const ID = /^(\d{6,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const partsOf = url => { try { const parsed = new URL(url); return [...parsed.searchParams.values(), ...parsed.pathname.split('/')]; } catch { return []; } };
/** The id-shaped query values of an address (6+ digits or a UUID), in order; [] for none or an address that does not parse. */
export const queryIdsOf = url => { try { return [...new URL(url).searchParams.values()].filter(value => ID.test(value)); } catch { return []; } };
/** Whether `other` carries one of `url`'s query ids as a whole query value or path segment: the same job. False when `url` has none. */
export const sameQueryId = (url, other) => { const ids = queryIdsOf(url), parts = new Set(partsOf(other)); return ids.some(id => parts.has(id)); };
/** The first of `items` whose address (`urlOf(item)`) carries one of `url`'s query ids, else null. */
export const byQueryId = (items, url, urlOf = item => item?.url) => (queryIdsOf(url).length && (items || []).find(item => sameQueryId(url, urlOf(item)))) || null;
