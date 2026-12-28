// What the person's own hand did on a form shown in the live view, kept by the page itself: which controls they emptied, and which still hold what stood there before anybody touched them.
// Page expressions only (strings), used by live.mjs: BY_HAND starts the record, EMPTIED and UNTOUCHED read it. Imports nothing. Guards: desktop/integration/extension/emptied-by-hand.test.mjs, site-default-kept.test.mjs.
// The record keeps what stood in each control when the form came to the person (`stood`, by the control's key: a page may draw it anew). What still stands there with no hand of theirs on it is the site's own (`untouched`):
// a country guessed from the visitor's address, a preset. Why (24 Dec 2026): it was kept as the person's answer, which outranks their saved facts. A hand that writes without a real key or press says so itself (`touched`).
const VALUE_AT = `e => (e.type === 'radio' || e.type === 'checkbox' ? String(e.checked) : String(e.value))`, KEY_AT = `e => (e.type === 'radio' ? (e.id || e.name + '=' + e.value) : e.id || e.name || '')`;
const TOUCH = `(globalThis.__jobadabraTouched ||= new Set())`;
const UNTOUCHED = `e => { const key = (${KEY_AT})(e), stood = globalThis.__jobadabraStood; return !!key && !!stood?.has(key) && stood.get(key) === (${VALUE_AT})(e) && !globalThis.__jobadabraTouched?.has(key); }`;

// Which controls the person emptied by hand, kept by the page from the live view's start (attachLive): a real key or press left it empty. A site's own script that empties a field sends no such event, and a page
// that loaded again has new controls: neither is their doing, so the kept answer stays (lib/kept-theirs.js). Spaces alone are empty, as the kept answers read them (lib/ready-handoff.js snapshotValue).
// Why (#5026, 21 Dec 2026): a reload was told by counting the empty fields, so a person who emptied every field got the old answers back.
const BY_HAND = `(() => {
  const by = globalThis.__jobadabraByHand ||= new WeakSet();
  if (globalThis.__jobadabraHandsSeen) return;
  globalThis.__jobadabraHandsSeen = true;
  const stands = () => { globalThis.__jobadabraStood = new Map([...document.querySelectorAll('input:not([type=file]):not([type=password]),select,textarea')].map(e => [(${KEY_AT})(e), (${VALUE_AT})(e)])); };
  if (document.readyState !== 'loading') stands();
  else for (const kind of ['pointerdown', 'keydown']) addEventListener(kind, event => { if (event.isTrusted && !globalThis.__jobadabraStood) stands(); }, true);   // a page opened under the view: as it stands at the first press
  addEventListener('input', event => {
    const e = event.composedPath()[0];
    if (event.isTrusted && typeof e?.value === 'string' && !document.documentElement.hasAttribute('data-jobadabra-driving')) ${TOUCH}.add((${KEY_AT})(e));
    if (event.isTrusted && typeof e?.value === 'string') by[!e.value.trim() && !e.validity?.badInput ? 'add' : 'delete'](e);
  }, true);
})()`;
// Did a real key or press of theirs change this control (never our fill's, which drives the same events)?
const TOUCHED = `e => { const key = (${KEY_AT})(e); return !!key && !!globalThis.__jobadabraTouched?.has(key); }`;
const EMPTIED = `e => {
  const by = globalThis.__jobadabraByHand;
  if (e.value.trim()) by?.delete(e);
  return !!by?.has(e);
}`;

export {BY_HAND, EMPTIED, TOUCHED, UNTOUCHED};
