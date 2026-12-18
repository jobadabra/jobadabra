// The page scripts' lookups that also see inside open shadow roots (a form built of web components keeps every field, label and button there): window.__jobadabraDeep
// {all(selector), one(selector), byId(id)}. Never our own panel's shadow root (ids jobadabra-*). A page with no shadow root costs nothing: the plain document call.
// Why (18 Dec 2026, owner's QA report #01, SmartRecruiters' one-click page): the fill read, asked and typed nothing there; every page script looked in the light DOM only.
// Loaded first wherever page scripts are injected (page-files.js PAGE_FILES, judge-sketch.js READER_FILES, background.js); a script loaded alone falls back to the plain calls.
// Guard: desktop/e2e/recorded/shadow-fill-1.
(() => {
  if (window.__jobadabraDeep) return;
  const ours = el => /^jobadabra/.test(el.id || '');
  // The open shadow roots of the page, nested ones too, in document order; kept for a moment, as one fill asks many times in a row. A kept list whose host left the page
  // (a component drawn again) is read again at once (Claude review on #4879: else a read-back looked at the old, detached fields).
  let roots = null, at = 0;
  const shadowRoots = () => {
    if (roots && Date.now() - at < 100 && roots.every(root => root.host?.isConnected)) return roots;
    const found = [];
    const walk = root => { for (const el of root.querySelectorAll('*')) if (el.shadowRoot && !ours(el)) { found.push(el.shadowRoot); walk(el.shadowRoot); } };
    walk(document);
    roots = found; at = Date.now();
    return found;
  };
  const all = selector => {
    const inPage = [...document.querySelectorAll(selector)], more = shadowRoots();
    return more.length ? inPage.concat(...more.map(root => [...root.querySelectorAll(selector)])) : inPage;
  };
  const one = selector => document.querySelector(selector) || shadowRoots().map(root => root.querySelector(selector)).find(Boolean) || null;
  const byId = id => (id ? document.getElementById(id) || shadowRoots().map(root => root.getElementById(id)).find(Boolean) || null : null);
  window.__jobadabraDeep = {all, one, byId};
})();
