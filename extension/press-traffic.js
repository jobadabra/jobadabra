// Whether anything left the page after a Submit, from the page's own list of its requests (A128): how many since the press and how the site answered, never an address, a name or an answer.
// Why (owner, 22 Dec 2026): "Let's make sure that we collect enough data/logs/evidences so that we can answer this question programtically". A press the page itself held back (a field it wants, a dead button) was never sent.
// "Something left" proves nothing: a counter or a check looks the same as the application. Guards: desktop/test/unit/extension/press-traffic.test.js, desktop/integration/extension/press-traffic.test.mjs.
const SENDS = ['fetch', 'xmlhttprequest', 'beacon', 'iframe', 'other'];   // what can carry an application; pictures, scripts and styles cannot
const LIST_FULL = 250;   // the browser's own limit for the list: a full one has stopped recording

// The click itself may send the form before the press is noted, so what left just before counts too: a little when the page told the time of its click, more when only the worker's time is known (it may have had to wake).
const LEAD_MS = 15_000, CLICK_LEAD_MS = 2000;

/**
 * Runs inside each frame (executeScript): it names nothing from this module. A request is in the list only once it has ended.
 * Ages are compared, not times: a page's own clock stands still while the computer sleeps, so after a sleep its requests carry times from long before the press.
 */
export function frameTraffic(pressAt, sends, lead) {
  const now = performance.now(), reach = Date.now() - pressAt + lead, all = performance.getEntriesByType('resource');
  const since = all.filter(one => now - one.startTime <= reach && sends.includes(one.initiatorType)), page = performance.getEntriesByType('navigation')[0];
  return {fresh: now <= reach, listed: all.length, statuses: since.map(one => one.responseStatus || 0), page: page?.responseStatus || 0};
}

/**
 * Pure: the frames' lists as one answer. `frames`: [{result}]; `expected`: how many frames the tab has.
 * -> {left: 'none' | 'some' | 'unknown', statuses}. 'none' needs every frame read, no list full and no document that began since the press; a status is 0 when the browser hides it.
 */
export function trafficOf(frames, {expected}) {
  const read = frames.map(frame => frame?.result).filter(Boolean);
  const pages = read.filter(one => one.fresh).map(one => one.page), statuses = [...pages, ...read.flatMap(one => one.statuses)].slice(0, 20);
  if (statuses.length) return {left: 'some', statuses};
  const whole = read.length > 0 && expected > 0 && read.length >= expected && read.every(one => one.listed < LIST_FULL);
  return {left: whole ? 'none' : 'unknown', statuses};
}

/** What left the tab since the press at `pressAt`, or since the page's own click (`clickedAt`) when it is known. A frame that cannot be read makes it 'unknown', never 'none'. */
export async function trafficSince(tabId, pressAt, clickedAt = 0) {
  try {
    const [frames, all] = await Promise.all([
      chrome.scripting.executeScript({target: {tabId, allFrames: true}, func: frameTraffic, args: clickedAt ? [clickedAt, SENDS, CLICK_LEAD_MS] : [pressAt, SENDS, LEAD_MS]}), chrome.webNavigation.getAllFrames({tabId})]);
    return trafficOf(frames, {expected: all?.length || 0});
  } catch { return {left: 'unknown', statuses: []}; }   // a closed tab or a page that may not be read: the evidence is missing, the watch goes on
}
