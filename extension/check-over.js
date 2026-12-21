// Is something another site drew standing over the page right now, the shape a site's check takes after Submit? Read by structure, so the press's watch can wait before it says "no confirmation came back".
// Why (owner, 21 Dec 2026, live on 0.9.81 and 0.9.82): the site put its picture check over the form after the press, the page's words did not change, and 20 s later the application was called unknown, under a toast.
// Invariants: it only delays a verdict, it never says what the frame is, never presses, types or reads inside it; a frame it misses leaves today's behaviour.
import {SUBMIT_WAIT_MS, samePage} from './tab-pages.js';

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

/**
 * One look of the press's watch. A check holds the press only while the page is as it was at the press, so a page that moved or changed (a confirmation, with a chat or cookie widget over it too) is read at once.
 * A widget can also lie over a page that confirms in words the fingerprint does not reach, so `read()` has the app's AI read the page once, at the time it would have been read without a hold.
 * `print`: the page's fingerprint now; `waiting()` when it holds. The hold is kept on the stored press (`heldAt`), so the gate on the tab's own pages (after-submit.js) holds with it.
 * -> {submit, since}: the press, and when the outcome's own time starts.
 */
export async function holdForCheck(tabId, {submit, url, print, waiting = () => {}, read = async () => {}}) {
  const asIs = print === submit.fingerprint && samePage(submit.url, url) && Date.now() - submit.at < CHECK_WAIT_MS && await checkOpen(tabId);
  if (!asIs) return {submit, since: submit.heldAt || submit.at};
  waiting();
  const due = !submit.heldRead && Date.now() - submit.at >= SUBMIT_WAIT_MS;
  const held = await keepHeld(tabId, submit.at, {heldAt: Date.now(), ...(due ? {heldRead: true} : {})});
  if (due && held) await read();
  return {submit: held || submit, since: Date.now()};
}

// Only the hold's own words go onto the press as it is stored now: a newer press, or one closed meanwhile, is left as it is (review on #5103). -> the press as written, or null.
async function keepHeld(tabId, pressAt, words) {
  const key = `submit:${tabId}`, {[key]: stored} = await chrome.storage.session.get(key);
  if (stored?.at !== pressAt || stored.closed) return null;
  await chrome.storage.session.set({[key]: {...stored, ...words}});
  return {...stored, ...words};
}
