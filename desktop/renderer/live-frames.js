// The live view's picture pacing: only the newest picture is ever painted, at most once per display refresh. Guard: test/unit/renderer/live-frames.test.js.

/**
 * push(frame) keeps the newest picture and asks for one paint; at the next refresh paint(frame) runs once with that newest picture; clear() drops one not painted yet.
 * schedule(fn): the display refresh (requestAnimationFrame in the window; a manual clock in tests).
 * Why (2026-10-28, owner: "the live view it's very laggish"): main sends a picture per screencast frame (measured 47 a second, 13-23 KB each) and the window sets each on the image.
 * Hypothesis, not yet measured on the owner's Mac: a busy window falls behind setting each one. A stale picture is worth nothing, so only the newest is painted; createLagMeter's log line confirms or refutes this.
 * Invariants: at most one paint is scheduled at a time; a paint always shows the last picture pushed before it; no picture, no paint.
 */
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
export function createFramePacer(paint, schedule = requestAnimationFrame) {
  let newest = null, scheduled = false;
  const run = () => {
    scheduled = false;
    const frame = newest; newest = null;
    if (frame) paint(frame);
  };
  return {
    push(frame) { newest = frame; if (!scheduled) { scheduled = true; schedule(run); } },
    clear() { newest = null; },
  };
}

/**
 * The window's picture: first(message) paints at once, frame(message) paints the newest once per refresh; both set `img.src` and call onShown(message) (size and lag bookkeeping).
 * session-live.js sets the live image only through this sink; test/unit/renderer/live-frames.test.js pins the sink's own behaviour.
 */
export function createPictureSink(img, schedule = requestAnimationFrame, onShown = () => {}) {
  const show = message => { img.src = `data:image/jpeg;base64,${message.data}`; onShown(message); };
  const pacer = createFramePacer(show, schedule);
  return {first: message => { pacer.clear(); show(message); }, frame: pacer.push, clear: pacer.clear};   // a still picture is newer than a frame not painted yet
}

/**
 * Picture age at paint: record(sentAt) when a picture is painted (sentAt = the Date.now() main stamped on it), take() every few seconds -> {frames, fps, p50, p95, max} and start over.
 * Why (2026-10-28, owner: "the live view it's very laggish", no numbers from his machine): the app log now says how old the painted picture was, so the next report has data, not a guess.
 */
export function createLagMeter(now = Date.now) {
  let ages = [], since = now();
  return {
    record(sentAt) { if (Number.isFinite(sentAt)) ages.push(Math.max(0, now() - sentAt)); },
    take() {
      const sorted = ages.sort((a, b) => a - b), seconds = Math.max(0.001, (now() - since) / 1000), at = share => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
      const out = {frames: sorted.length, fps: Math.round((sorted.length / seconds) * 10) / 10, p50: at(0.5), p95: at(0.95), max: sorted.at(-1) ?? 0};
      ages = []; since = now();
      return out;
    },
  };
}

/**
 * What the live stage shows for the view's state (renderer/live-view-state.js). {kind: picture|off|closed|waiting, title, text, action: 'Watch live'|''}.
 * `kind`: hidden|opening|showing|closed; `note`: why the last ask failed or why the page is closed; `input`: the card takes clicks and keys.
 * Why (2026-10-28, owner screenshot: a broken image icon with its alt text where the live page should be): the image exists before any picture does, so the stage decides what to draw.
 * Why (5 Nov 2026, owner: the preview "should not show by default, only on request", and "Try again" for ever; spec 2026-11-05-applying-redesign, decision 4): nothing streams until
 * Watch live; a closed page says why with nothing to press (asking never brings it back); a failed open of a page that exists offers Watch live again.
 */
export function stageState({kind = 'hidden', note = '', input = false} = {}) {
  if (kind === 'showing' || kind === 'still') return {kind: 'picture'};   // still: the last picture of a confirmed Send, nothing streaming
  if (kind === 'closed') return {kind: 'closed', title: t('helperFlow.liveClosed'), text: note, action: ''};
  if (kind === 'opening') return {kind: 'waiting', title: t('helperFlow.liveOpening'), text: t('helperFlow.livePictureSoon'), action: ''};
  const lead = input ? t('helperFlow.liveOpenLead') : t('helperFlow.liveHiddenLead');
  return {kind: 'off', title: t('helperFlow.liveHidden'), text: note || t('helperFlow.livePictureOnRequest', {lead}), action: t('helperFlow.watchLive')};
}

/**
 * A press on the live picture counts only when the picture has stood still: see(key) is told where it is (place in the window, scroll of the page inside it); steady() is false for `ms` after a change.
 * Why (A170, safety, owner live on 0.9.93, 22 Dec 2026): the card above grew and pushed the picture down under the pointer, so a click landed elsewhere on the employer's page, where a button can send.
 */
export function createSteadyGate(now = () => performance.now(), ms = 500) {
  let key = null, movedAt = -Infinity;
  return {
    see(next) { if (key !== null && next !== key) movedAt = now(); key = next; },
    steady: () => now() - movedAt >= ms,
  };
}

/**
 * Whether a wheel over the live picture is the employer's page's: the page takes input and this window's own scroll can still be stopped. A scroll that began outside the picture keeps its owner
 * (Chrome hands the rest of it over as not cancelable): sent to the page too, both moved (A170, owner live on 0.9.93, 22 Dec 2026: the drawer and the page scrolled together).
 */
export const wheelGoesToPage = (event, takes) => !!takes && event.cancelable !== false;

/**
 * The screen's side of A108. painted() on every picture; look() on a timer: once none was painted for `quietMs` while `watching()`, check(quietFor) -> a promise of
 * true when the freeze was written down, and then no more until the next picture; false (a page that is only still) is asked again after `everyMs`.
 */
export function createQuietWatch({watching, check, now = Date.now, quietMs = 15000, everyMs = 10000}) {
  let since = 0, asked = 0, told = false;
  return {
    painted() { since = now(); told = false; },
    look() {
      const at = now();
      if (!watching()) { since = 0; return; }   // hidden, or no picture is wanted: the quiet starts again
      if (!since) { since = at; return; }
      if (told || at - since < quietMs || at - asked < everyMs) return;
      asked = at;
      check(at - since)?.then(wrote => { told = !!wrote; }, error => console.warn('frozen live view not checked', String(error?.message || error)));
    },
  };
}

/** Looks every 5 s while `node` is on the page; returns the function each painted picture calls. */
export function quietWhileShown(node, watch) {
  let timer = 0;
  return () => {
    watch.painted();
    timer ||= setInterval(() => { if (node.isConnected) watch.look(); else { clearInterval(timer); timer = 0; } }, 5000);
  };
}
