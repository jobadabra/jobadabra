// Whether anything left the page after a Submit, from the page's own list of its requests (A128): how many since the press and how the site answered, never an address, a name or an answer.
// Why (owner, 22 Dec 2026): "Let's make sure that we collect enough data/logs/evidences so that we can answer this question programtically". A press the page itself held back (a field it wants, a dead button) was never sent.
// "Something left" proves nothing: a counter or a check looks the same as the application. Guards: desktop/test/unit/extension/press-traffic.test.js, desktop/integration/extension/press-traffic.test.mjs.
const SENDS = ['fetch', 'xmlhttprequest', 'beacon', 'iframe', 'other'];   // what can carry an application; pictures, scripts and styles cannot
const LIST_FULL = 250;   // the browser's own limit for the list: a full one has stopped recording

/** Runs inside each frame (executeScript): it names nothing from this module. A request is in the list only once it has ended. */
export function frameTraffic(pressAt, sends) {
  const all = performance.getEntriesByType('resource'), since = all.filter(one => performance.timeOrigin + one.startTime >= pressAt && sends.includes(one.initiatorType));
  const page = performance.getEntriesByType('navigation')[0];
  return {born: performance.timeOrigin, listed: all.length, statuses: since.map(one => one.responseStatus || 0), page: page?.responseStatus || 0};
}

/**
 * Pure: the frames' lists as one answer. `frames`: [{result}]; `expected`: how many frames the tab has; `pressAt`: when Submit was pressed.
 * -> {left: 'none' | 'some' | 'unknown', statuses}. 'none' needs every frame read, no list full and no document that began after the press; a status is 0 when the browser hides it.
 */
export function trafficOf(frames, {expected, pressAt}) {
  const read = frames.map(frame => frame?.result).filter(Boolean);
  const pages = read.filter(one => one.born > pressAt).map(one => one.page), statuses = [...pages, ...read.flatMap(one => one.statuses)].slice(0, 20);
  if (statuses.length) return {left: 'some', statuses};
  const whole = read.length > 0 && expected > 0 && read.length >= expected && read.every(one => one.listed < LIST_FULL);
  return {left: whole ? 'none' : 'unknown', statuses};
}

/** What left the tab since the press at `pressAt`. A frame that cannot be read makes it 'unknown', never 'none'. */
export async function trafficSince(tabId, pressAt) {
  try {
    const [frames, all] = await Promise.all([
      chrome.scripting.executeScript({target: {tabId, allFrames: true}, func: frameTraffic, args: [pressAt, SENDS]}), chrome.webNavigation.getAllFrames({tabId})]);
    return trafficOf(frames, {expected: all?.length || 0, pressAt});
  } catch { return {left: 'unknown', statuses: []}; }   // a closed tab or a page that may not be read: the evidence is missing, the watch goes on
}
