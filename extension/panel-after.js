// What a page shows that it did not show before the person's (or the watch's) Submit: the site's answer, wherever on the page it is. Injected before panel-learn.js (panel-files.js); the watch reads it (after-press-read.js).
// Why (21 Dec 2026, owner: "analyze the page and understand if we got a confirmation message/content"): the read was the first 1,500 characters of the page, so a message under a long form, a toast that
// disappears or a line beside the button was never seen. Lines only, compared in the page itself; typed values are not page text (inputs have none, editable boxes are skipped). Nothing is logged.
(() => {
  if (window.__jobadabraAfterPress) return;
  const LINES = 400, LINE = 300;
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim().slice(0, LINE);
  // The text a person reads, one entry a line, without what they typed into an editable box.
  const lines = root => {
    const typed = new Set();
    for (const box of root.querySelectorAll('[contenteditable=""], [contenteditable="true"]')) for (const line of String(box.innerText || '').split('\n')) typed.add(clean(line));
    return String(root.innerText || '').split('\n').map(clean).filter(line => line && !typed.has(line)).slice(0, LINES);
  };
  // Lines are compared by their shape, so a clock or a countdown is not news every second. Changes are read in small batches: a busy page is not re-read on every mutation.
  const shape = line => line.replace(/\d+/g, '#');
  const WATCH_MS = 3 * 60 * 1000, BATCH_MS = 200;
  let before = null, shown = null, observer = null, startedAt = 0, ends = 0;
  const pending = new Set();
  const flush = () => { const nodes = [...pending]; pending.clear(); nodes.forEach(note); };
  const note = node => {
    const element = node?.nodeType === 1 ? node : node?.parentElement;
    if (!element?.isConnected || element.closest('[contenteditable=""], [contenteditable="true"], script, style') || !element.getClientRects().length) return;
    for (const line of lines(element)) if (!before.has(shape(line)) && shown.size < LINES) shown.set(shape(line), line);
  };
  window.__jobadabraAfterPress = {
    // At the press, before the page's own handlers run: what it shows now, then every new line as it appears, also one that is gone again a moment later.
    start() {
      if (Date.now() - startedAt < 3000 || !document.body) return;   // the button's click and the form's submit are one press
      startedAt = Date.now();
      observer?.disconnect(); clearTimeout(ends); pending.clear();
      before = new Set(lines(document.body).map(shape)); shown = new Map();
      observer = new MutationObserver(records => {
        if (!pending.size) setTimeout(flush, BATCH_MS);
        for (const record of records) { if (record.type === 'childList') record.addedNodes.forEach(node => pending.add(node)); else pending.add(record.target); }
      });
      observer.observe(document.body, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'open']});
      ends = setTimeout(() => observer.disconnect(), WATCH_MS);
    },
    // -> {marked, now: new lines on the page, gone: new lines no longer on it}. marked false: no press was made in this document (another frame, or the page after a navigation).
    read() {
      if (!before) return {marked: false, now: [], gone: []};
      flush();
      const current = lines(document.body), fresh = current.filter(line => !before.has(shape(line))), there = new Set(current.map(shape));
      return {marked: true, now: fresh, gone: [...shown].filter(([key]) => !there.has(key)).map(([, line]) => line)};
    },
  };
})();
