// Window navigation memory, never form values: page and tab names outlive a quit (`kept`); what names a session or an open panel goes with the window (`remembered`).
/** Read or keep a navigation identifier for this window; unavailable storage leaves navigation usable. */
export const remembered = (key, value) => {
  try { if (value === undefined) return sessionStorage.getItem(key); sessionStorage.setItem(key, value); } catch { /* Memory is optional. */ }
  return null;
};
// Page and tab names (A210, owner, 0.9.97: "refreshing/restarting in Applying screen doesn't rememember/keep the same tab"): they come back after a refresh, an update or a quit.
// Only those names are kept here, never a search text, an answer or a job id (those stay in `remembered`, gone with the window).
export const kept = (name, value) => {
  try { if (value === undefined) return localStorage.getItem(`jobadabra.${name}`); localStorage.setItem(`jobadabra.${name}`, value); } catch { /* Memory is optional. */ }
  return null;
};
/** The kept name if it is still one of `offered`, else null (the page's own default then). */
export const keptOne = (name, offered) => { const value = kept(name); return offered.includes(value) ? value : null; };
/** Restore only destinations still offered by the current window, with safe first-launch defaults. */
export function restoreView({document, openView, settingsPage, fallback, taken = () => false}) {
  if (taken()) return;   // a clicked notification or a link already opened its own place
  const view = kept('view'), section = kept('settings-page');
  const offered = [...document.querySelectorAll('.view')].some(node => node.dataset.view === view);
  openView(offered ? view : fallback);
  if (offered && view === 'settings' && [...document.querySelectorAll('[data-settings-page]')].some(node => node.dataset.settingsPage === section)) settingsPage(section);
}
