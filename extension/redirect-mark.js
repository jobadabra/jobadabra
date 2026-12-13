// Keeps a tab the app's own when the site's server redirects its marked address to one with a #part of its own: the browser then drops the app's mark (#jobpilotto-fill=<session>) and puts the site's part in its place.
// Invariants: 1. only a server redirect of the very navigation that carried the mark counts; a link, a script or an address the person types never does. 2. The site's address is left as it is (a site may find its page by its #part).
// Guards: desktop/test/unit/extension/redirect-mark.test.js, desktop/integration/extension/triage-read-apply-moves.test.mjs.
const MARK = /#jobpilotto-fill(?:=[A-Za-z0-9_-]{1,64})?$/;   // the rule of tab-pages.js MARK_RE (a test keeps the two equal)

/**
 * Watches main-frame navigations and calls `claim(tabId, address)` once for a marked tab whose redirect lost the mark; `address` is the landed one with the mark after it, so a reader of marked addresses (parseMark, stripMark) works on it unchanged.
 * Takes {claim, chrome}; returns nothing. Without the webNavigation permission it does nothing.
 */
export function watchRedirectedMarks({claim, chrome = globalThis.chrome}) {
  const marks = new Map();   // tab id -> the mark of the navigation that is under way
  chrome.webNavigation?.onBeforeNavigate.addListener(({frameId, tabId, url}) => {
    if (frameId !== 0) return;
    const mark = MARK.exec(url)?.[0];
    if (mark) marks.set(tabId, mark); else marks.delete(tabId);
  });
  chrome.webNavigation?.onCommitted.addListener(({frameId, tabId, url, transitionQualifiers = []}) => {
    if (frameId !== 0) return;
    const mark = marks.get(tabId);
    marks.delete(tabId);
    if (mark && !MARK.test(url) && /^https?:/.test(url) && transitionQualifiers.includes('server_redirect')) claim(tabId, `${url}${mark}`);
  });
  chrome.tabs?.onRemoved?.addListener(tabId => marks.delete(tabId));
}
