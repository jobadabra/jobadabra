// What a version changes, for the pop-up before an update (renderer/pages/update-dialog.js): its first headlines from the website's list of versions, the same the changelog page shows.
// Why (owner, 14 Dec 2026: "on clicking the Update button in the bottom left corner, can't we show a pop-up where the user can see/click the changelog before updating?").
// Never in the update's way: no answer in time, an unknown version or an odd shape is no headlines, and the pop-up then has the link alone. The site writes the notes in English only.
// Guard: test/unit/main/update-notes.test.js.

const LIST = 'https://www.jobadabra.top/changelog.json';
export const MOST = 5;
const WAIT_MS = 5000;   // Why (15 Dec 2026): the pop-up is open meanwhile and Update now works; later than this the person has read the link
const DEMO_ITEMS = [{lead: 'See search results', text: 'When a search runs out of time, you can see which jobs it found.'}, {lead: 'Review job emails', text: 'Job alert emails put each job on its own line, with options to view it or mark it as not a job.'},
  {lead: 'Send feedback in context', text: 'The feedback window opens over the run or dialog you’re viewing.'}, {lead: 'Faster first matches', text: 'The first jobs of a search show sooner.'}];

const line = item => (typeof item?.lead === 'string' && typeof item.text === 'string' && item.lead.trim() ? {lead: item.lead.trim().slice(0, 80), text: item.text.trim().slice(0, 220)} : null);
/** A version's headlines from the site's list: its top ones, then its own new things, improvements and fixes, each once, MOST at most; [] when it is not there. */
export function headlines(list, version) {
  const entry = Array.isArray(list) ? list.find(each => each?.version === version) : null, seen = new Set();
  const groups = Array.isArray(entry?.groups) ? entry.groups : [], of = kind => groups.filter(group => group?.kind === kind).flatMap(group => (Array.isArray(group.items) ? group.items : []));
  return [...(Array.isArray(entry?.top) ? entry.top : []), ...of('features'), ...of('improvements'), ...of('fixes')].map(line)
    .filter(item => item && !seen.has(item.lead.toLowerCase()) && seen.add(item.lead.toLowerCase())).slice(0, MOST);
}
/** The version's headlines, [{lead, text}], for the pop-up; it never throws. Under the e2e it reads the fake release server, never the real site. */
export async function updateNotes(version, {demo = false, fetcher = globalThis.fetch, env = process.env, wait = WAIT_MS} = {}) {
  const list = env.JOBADABRA_E2E ? env.JOBADABRA_E2E_UPDATES_URL && `${env.JOBADABRA_E2E_UPDATES_URL}/changelog.json` : LIST;
  if (demo) return DEMO_ITEMS;
  if (!list) return [];
  try {
    const response = await fetcher(list, {signal: AbortSignal.timeout(wait)});
    return response.ok ? headlines(await response.json(), version) : [];
  } catch { return []; }
}
