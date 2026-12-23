// Which addresses the page browser may open and load while it is a practice (spec 2026-12-23-check-from-the-phone-design.md, 1/4): this computer's own, never a real site.
const HOSTS = ['127.0.0.1', 'localhost', '[::1]'], INSIDE = ['chrome-extension:', 'data:', 'blob:', 'about:', 'devtools:'];
/** Pure: true for a page of this computer or a part of the page itself; false for everything else, also an address that cannot be read. */
export function localOnly(address) {
  let url;
  try { url = new URL(address); } catch { return false; }
  return INSIDE.includes(url.protocol) || (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && HOSTS.includes(url.hostname));
}
