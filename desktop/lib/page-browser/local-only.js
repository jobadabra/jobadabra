// Which addresses the page browser may open and load (spec 2026-12-23-check-from-the-phone-design.md): this computer's own, and a real site only for a job held at a robot check (3/4, lib/own-browser-jobs.js).
const HOSTS = ['127.0.0.1', 'localhost', '[::1]'], INSIDE = ['chrome-extension:', 'data:', 'blob:', 'about:', 'devtools:'];
/** Pure: true for a page of this computer or a part of the page itself; false for everything else, also an address that cannot be read. */
export function localOnly(address) {
  let url;
  try { url = new URL(address); } catch { return false; }
  return INSIDE.includes(url.protocol) || (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && HOSTS.includes(url.hostname));
}
/** Pure: what a page browser may open and load: `site` (a job held at a check, 3/4) adds the web's own addresses, never a file or another scheme; otherwise localOnly. */
export function pageAddress(address, site = false) {
  if (!site) return localOnly(address);
  let url;
  try { url = new URL(address); } catch { return false; }
  return INSIDE.includes(url.protocol) || ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol);
}
