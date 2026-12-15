// The floor "the server never presses Submit" as a net under the filler (private spec jobadabra-lab:docs/specs/2026-10-17-ready-to-send.md): the extension has no Submit path, and this stops what it would never do anyway.
// Why (10 Nov 2026, cs 3/4, owner chose Build it now): the one exception is the press of the auto night that submit-gate.js permitted, let through by `allow` below; fill and readiness keep the full net.
// Every request the night's browser makes goes through `net`: a form submission (a POST that navigates a page) or a POST/PUT whose address ends in a submit or apply word is refused and counted. A CV upload on choice
// (a multipart POST that is not a navigation) goes through: the fill needs it. A word list is a safety floor here, never a meaning. Guard: desktop/test/unit/ready-fill/ready-fill.test.js.
import {SETTLE_MS, cutNetwork, settlePending} from './settle.mjs';

const SUBMIT_PATH = /\/(submit|apply|applications?)(\.json)?\/?$/i;

// Pure: is this request a submit? `request` is {method, url, navigation}.
export function looksLikeSubmit({method, url, navigation}) {
  if (!['POST', 'PUT', 'PATCH'].includes(String(method).toUpperCase())) return false;
  if (navigation) return true;
  try { return SUBMIT_PATH.test(new URL(url).pathname); } catch { return false; }
}

// Routes a Playwright context: -> {blocked: [{host, method}], allowed} that fills as requests are refused or let through.
// allow(request): the auto night's one way through (auto-night.mjs: only its job's own pages, only while submit-gate.js's permit lasts); the fill and readiness nights pass none, so nothing passes.
// refused(request): told of each refused send after it was refused (the auto night ends a job whose page sent itself early).
// Every verdict on its way is kept in `pending` (a Set of promises), so a page is closed only once its writes were refused (leave below).
export async function net(context, {allow = () => false, refused = () => {}} = {}) {
  const state = {blocked: [], allowed: 0, pending: new Set()};
  const settle = verdict => { const kept = Promise.resolve(verdict).catch(() => {}); state.pending.add(kept); kept.finally(() => state.pending.delete(kept)); return kept; };
  await context.route('**/*', route => {
    const request = route.request();
    const submit = looksLikeSubmit({method: request.method(), url: request.url(), navigation: request.isNavigationRequest()});
    if (submit && allow(request) === true) { state.allowed++; return settle(route.continue()); }
    if (submit) { state.blocked.push({host: new URL(request.url()).hostname, method: request.method()}); try { refused(request); } catch {} return settle(route.abort('blockedbyclient')); }
    return settle(route.continue());
  });
  return state;
}

/** The page's own CDP interception for its way out: every submit-like send is refused (counted in `guard.blocked`), the rest goes on; each verdict is kept in `guard.pending`. -> the session, or null. */
async function wayOut(page, guard) {
  const cdp = await Promise.resolve().then(() => page.context().newCDPSession(page)).catch(() => null);
  if (!cdp) return null;
  cdp.on('Fetch.requestPaused', ({requestId, request, resourceType}) => {
    const submit = looksLikeSubmit({method: request?.method, url: request?.url, navigation: resourceType === 'Document'});
    if (submit) { try { guard?.blocked.push({host: new URL(request.url).hostname, method: request.method}); } catch {} }
    const verdict = cdp.send(submit ? 'Fetch.failRequest' : 'Fetch.continueRequest', submit ? {requestId, errorReason: 'BlockedByClient'} : {requestId}).catch(() => {});
    guard?.pending.add(verdict); verdict.finally(() => guard?.pending.delete(verdict));
  });
  return cdp.send('Fetch.enable', {patterns: [{urlPattern: '*', requestStage: 'Request'}]}).then(() => cdp, () => null);
}
/**
 * Close a page with a net on its way out too: the page is cut off the network (settle.mjs cutNetwork), its own CDP interception refuses every submit-like send, it goes to
 * about:blank under it, every verdict settles (at most SETTLE_MS), and only then it closes. `guard` is net's state (its counts and pending verdicts). -> nothing; never throws.
 * Why (15 Dec 2026, #4787, measured on Chromium): the route above refuses a beacon while the page lives, but one sent on pagehide escaped it every time (8 of 8): Playwright
 * lets a paused request go once its frame is gone, and Chrome lets one go when its tab closes or its client detaches. A session of the page's own needs no frame.
 * Guard: desktop/integration/extension/no-submit-leave.test.mjs.
 */
export async function leave(page, guard) {
  if (!page || page.isClosed?.()) return;
  const cdp = await wayOut(page, guard).catch(() => null);   // nothing is let through on the way out, not even the auto night's press (it is over by then)
  if (cdp) await cutNetwork((method, params) => cdp.send(method, params));   // and the page is offline before it leaves: a send on pagehide fails at the network layer
  await Promise.resolve().then(() => page.goto('about:blank', {timeout: SETTLE_MS})).catch(() => {});
  await settlePending(guard?.pending);   // bounded (ready-fill/settle.mjs): a verdict that never settles never holds the close
  await Promise.resolve().then(() => page.close()).catch(() => {});
}

/** Every page of the context left as `leave` does, before the context closes. -> nothing; it never throws. */
export async function leaveAll(context, guard) {
  let pages = [];
  try { pages = context?.pages?.() || []; } catch { /* a context already gone: nothing to leave */ }
  for (const page of pages) await leave(page, guard);
}
