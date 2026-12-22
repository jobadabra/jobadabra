// The one count behind the page panel's "N of M" and its ring and bar (review.js).
// Why (14 Nov 2026, owner/coordinator): the panel counted every optional field Claude filled as required (14 of 25 on a form whose page marks 18); only a required question, or an optional answer Claude wrote that is still empty, can hold Ready back, so only those are counted.
// A classic content script (no imports): it puts the function on window, and review.js's helper guard names it.
(() => {
  /**
   * @param {{required?: boolean, filled?: boolean, type?: string, blocks?: boolean}[]} rows the panel's entries; `blocks` = an answer Claude wrote or the person changed that Ready waits for
   * @returns {{required: number, filled: number, pending: number, slots: number, total: number, left: number}} the page's required questions, the empty optional answers that block Ready, the empty required upload slots (Ready waits for them too, so they count only while empty), and the sums: `left` is 0 exactly when nothing blocks Ready
   */
  window.__jobadabraRequiredCount = rows => {
    const list = (Array.isArray(rows) ? rows : []).filter(Boolean);
    // Why-changed: a required upload counted only while empty (a "slot" beside the questions) — A98, owner's live test of 0.9.85 via coordinator 27: the panel said 6 of 7
    // where the app said 7 of 8. A required upload is a required question, filled or not; `slots` still names the empty ones for "Attachments left".
    const need = list.filter(row => row.required === true);
    const filled = need.filter(row => row.filled === true).length;
    const pending = list.filter(row => row.required !== true && row.blocks === true && row.filled !== true).length;
    const slots = need.filter(row => row.type === 'file' && row.filled !== true).length;
    return {required: need.length, filled, pending, slots, total: need.length + pending, left: need.length - filled + pending};
  };
})();
