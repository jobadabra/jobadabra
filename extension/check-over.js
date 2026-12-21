// Is something another site drew standing over the page right now, the shape a site's check takes after Submit? Read by structure, so the press's watch can wait before it says "no confirmation came back".
// Why (owner, 21 Dec 2026, live on 0.9.81 and 0.9.82): the site put its picture check over the form after the press, the page's words did not change, and 20 s later the application was called unknown, under a toast.
// Invariants: it only delays a verdict, it never says what the frame is, never presses, types or reads inside it; a frame it misses leaves today's behaviour.

/** Injected into the page (self-contained). -> true when another site's frame, big enough to be worked in, is drawn on top at its own centre, in a layer above the page. */
export function drawnOver() {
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
}

/** -> whether `tabId` shows such a layer now; a page that cannot be read says false. */
export async function checkOpen(tabId) {
  const [shot] = await chrome.scripting.executeScript({target: {tabId}, func: drawnOver}).catch(() => []);
  return shot?.result === true;
}

// Why (owner, 21 Dec 2026, live: "No confirmation came back… do not send it again" lay over the site's open check): while a check stands over the page nothing has been decided, so nothing is said. Kept under the
// app's own 3 minutes for a press with no word (desktop/lib/background-apply-controller.js sweepStalled), which would give the verdict anyway.
export const CHECK_WAIT_MS = 150 * 1000;

/** Stays while a check stands over the press's page, at most CHECK_WAIT_MS from the press; `waiting()` on each look. -> when the outcome's own time starts: now after a check, else `since` unchanged. */
export async function afterCheck(tabId, pressAt, since, waiting = () => {}) {
  let from = since;
  while (Date.now() - pressAt < CHECK_WAIT_MS && await checkOpen(tabId)) {
    waiting();
    await new Promise(resolve => setTimeout(resolve, 1000));
    from = Date.now();
  }
  return from;
}
