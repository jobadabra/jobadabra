// Whether the person's cursor is still in a field they typed in: then no Next and no Send goes by itself (A176, owner 22 Dec 2026, via coordinator 27).
// Why: someone who stops in the middle of a sentence would get the half-written answer sent. It only ever holds back: the Submit gate is as it was and is simply not asked yet.
const look = () => {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at?.dataset?.jobadabraHand !== undefined;   // set on their own typing only (page/menu-lists.js)
};
/** -> true only when the page says so; a page that cannot be asked holds nothing. */
export const handInField = (tabId, frameId = 0) => chrome.scripting.executeScript({target: {tabId, frameIds: [frameId ?? 0]}, func: look})
  .then(rows => rows?.[0]?.result === true, () => false);
