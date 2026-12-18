// The page scripts' lookups that also see inside open shadow roots (a form built of web components keeps every field, label and button there): window.__jobadabraDeep
// {all(selector), one(selector), byId(id)}. Never our own panel's shadow root (ids jobadabra-*). A page with no shadow root costs nothing: the plain document call.
// Why (18 Dec 2026, owner's QA report #01, SmartRecruiters' one-click page): the fill read, asked and typed nothing there; every page script looked in the light DOM only.
// Loaded first wherever page scripts are injected (page-files.js PAGE_FILES, judge-sketch.js READER_FILES, background.js); a script loaded alone falls back to the plain calls.
// Guard: desktop/e2e/recorded/shadow-fill-1.
(() => {
  if (window.__jobadabraDeep) return;
  const ours = el => /^jobadabra/.test(el.id || '');
  // The open shadow roots of the page, nested ones too, in document order; kept until the page's structure changes (a host added, removed or drawn again, in the page
  // or inside a root), as one fill asks many times in a row. Claude review on #4879: a kept list on a clock missed a component drawn right after a lookup.
  let roots = null, candidates = [];
  // Why (#4879): attachShadow on an existing element emits no child-list mutation. Keep the unhosted elements to check for upgrades.
  const upgraded = el => !!el.shadowRoot;
  const forget = () => { roots = null; candidates = []; };
  const watcher = typeof MutationObserver === 'function' ? new MutationObserver(forget) : null;
  const watch = root => watcher?.observe(root, {childList: true, subtree: true});
  const shadowRoots = () => {
    if (watcher?.takeRecords().length) roots = null;   // a change in this same task: its record is not delivered yet
    if (roots && watcher && !candidates.some(upgraded)) return roots;
    candidates = [];
    const found = [];
    const walk = root => {
      for (const el of root.querySelectorAll('*')) {
        if (!el.shadowRoot) candidates.push(el);
        else if (!ours(el)) { found.push(el.shadowRoot); walk(el.shadowRoot); }
      }
    };
    walk(document);
    watcher?.disconnect(); watch(document); found.forEach(watch);
    roots = found;
    return found;
  };
  const all = selector => {
    const inPage = [...document.querySelectorAll(selector)], more = shadowRoots();
    return more.length ? inPage.concat(...more.map(root => [...root.querySelectorAll(selector)])) : inPage;
  };
  const one = selector => document.querySelector(selector) || shadowRoots().map(root => root.querySelector(selector)).find(Boolean) || null;
  const byId = id => (id ? document.getElementById(id) || shadowRoots().map(root => root.getElementById(id)).find(Boolean) || null : null);
  window.__jobadabraDeep = {all, one, byId, shadowRoots};
})();
