// The floor "the server never presses Submit" as a net under the filler (private spec jobadabra-lab:docs/specs/2026-10-17-ready-to-send.md): the extension has no Submit path, and this stops what it would never do anyway.
// Why (10 Nov 2026, cs 3/4, owner chose Build it now): the one exception is the press of the auto night that submit-gate.js permitted, let through by `allow` below; fill and readiness keep the full net.
// The second (21 Dec 2026, owner: "Build it.."): a run whose form is held open for the person, whose own press in the live view may send it (held-press.mjs).
// Every request the night's browser makes goes through `net`: a form submission (a POST that navigates a page) or a POST/PUT whose address ends in a submit or apply word is refused and counted. A CV upload on choice
// (a multipart POST that is not a navigation) goes through: the fill needs it. A word list is a safety floor here, never a meaning. Guard: desktop/test/unit/ready-fill/ready-fill.test.js.
const SUBMIT_PATH = /\/(submit|apply|applications?)(\.json)?\/?$/i;

// Pure: is this request a submit? `request` is {method, url, navigation}.
export function looksLikeSubmit({method, url, navigation}) {
  if (!['POST', 'PUT', 'PATCH'].includes(String(method).toUpperCase())) return false;
  if (navigation) return true;
  try { return SUBMIT_PATH.test(new URL(url).pathname); } catch { return false; }
}

// Routes a Playwright context: -> {blocked: [{host, method}], allowed} that fills as requests are refused or let through.
// allow(request): the auto night's one way through (auto-night.mjs: only its job's own pages, only while submit-gate.js's permit lasts); the fill and readiness nights pass none, so nothing passes.
// A held form's (held-press.mjs) answers after the site reserved the person's one attempt; the request waits for it here.
// refused(request): told of each refused send after it was refused (the auto night ends a job whose page sent itself early).
// stay: a held form's page must outlive a refused send. Why (21 Dec 2026, held-form-press.test.mjs): an aborted page change puts Chrome's error page there, and the person's answers with it are gone;
// "no content" (204) leaves the page as it is. A request in the background is still aborted, so the page never takes a refusal for a success.
export async function net(context, {allow = () => false, refused = () => {}, stay = false} = {}) {
  const state = {blocked: [], allowed: 0};
  await context.route('**/*', async route => {
    const request = route.request();
    const submit = looksLikeSubmit({method: request.method(), url: request.url(), navigation: request.isNavigationRequest()});
    if (submit && await allow(request) === true) { state.allowed++; return route.continue(); }
    if (submit) { state.blocked.push({host: new URL(request.url()).hostname, method: request.method()}); try { refused(request); } catch {}
      return stay && request.isNavigationRequest() ? route.fulfill({status: 204}) : route.abort('blockedbyclient'); }
    return route.continue();
  });
  return state;
}
