// Is another site's frame, big enough to be worked in, standing on top of this page right now? The one read, by structure, for the press's watch (check-over.js) and the panel's Submit listener.
// Invariant: it only looks; it never says what the frame is and never reads inside it. Self-contained: the watch injects the function by itself.

/** -> true when such a frame is drawn on top at its own centre, in a layer above the page. */
globalThis.__jobadabraDrawnOver = function drawnOver() {
  const layered = node => {
    for (let at = node; at && at !== document.body; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (['fixed', 'absolute'].includes(style.position) && Number(style.zIndex) > 0) return true;
    }
    return false;
  };
  const elsewhere = frame => { try { return new URL(frame.src, location.href).origin !== location.origin; } catch { return false; } };
  return [...document.querySelectorAll('iframe[src]')].some(frame => {
    const box = frame.getBoundingClientRect();
    if (box.width < 250 || box.height < 200 || !frame.checkVisibility({visibilityProperty: true, opacityProperty: true}) || !elsewhere(frame)) return false;
    return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === frame && layered(frame);
  });
};
