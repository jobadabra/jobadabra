// When the person leaves the live view nobody sees the cursor any more, so the hold on the field they typed in ends (extension/hand-in-field.js) and the page is judged as it stands. A176.
// The box also loses the cursor, with nothing typed or pressed, except a search or suggestion box: some drop text that was not picked from their list, so it is left as it is (that text is no answer).
const LEAVE = `(() => {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement || at?.contentDocument?.activeElement) at = at.shadowRoot?.activeElement || at.contentDocument.activeElement;
  if (at?.dataset?.jobadabraHand === undefined) return;
  delete at.dataset.jobadabraHand;
  if (at.getAttribute('role') !== 'combobox' && !at.getAttribute('aria-autocomplete')) at.blur();
})()`;
/** `cdps`: the page's session and those of its frames in another process. Never throws: a page that is gone has no cursor to drop. */
export const leaveField = cdps => Promise.all(cdps.map(cdp => Promise.resolve(cdp.send?.('Runtime.evaluate', {expression: LEAVE})).catch(() => {})));
