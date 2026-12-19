// Settings → Gmail → Connect Gmail through Truto's Google-verified app, the app's side (owner, 10 Dec 2026: "Truto for good"; the card approved 11 Dec 2026,
// "Ship as shown (Recommended)"; plan docs/superpowers/plans/2026-12-10-gmail-truto.md 5/6). The engine owns the secret-store items (src/sources/gmail_truto.py:
// the tenant, the account, its address); here: the browser step. The app asks the website for Truto's connect link for this computer's tenant, opens it in the
// person's own browser (Google forbids its sign-in inside an app window), and waits for the account id the website hands to this app's own socket after the
// consent (lib/oauth-handoff.js, flow `gmail-connect`); then the engine keeps it and reads the address once. No Truto key and no mail ever pass this file.
// Guard: test/unit/main/gmail-truto.test.js.
import {begin, cancel as cancelFlow, fail} from './oauth-handoff.js';

export const SITE = process.env.JOBADABRA_SITE || 'https://www.jobadabra.top';
const FLOW = 'gmail-connect';
let active;   // Cancel is available before the OAuth handoff starts.
// The route the app offers (the engine's src/sources/gmail_route.py GMAIL_THROUGH_TRUTO: the same switch). Off brings back the app-password card, kept in the
// code (owner, 10 Dec 2026: "leave the Google App Password implementation commented/disabled. Don't delete the code").
export const GMAIL_THROUGH_TRUTO = true;
// Off (owner, 12 Dec 2026: "Gmail only (Recommended)"): the engine's src/sources/gmail_route.py READ_CALENDAR, the same switch. Always on then sends no
// Google sign-in to the repo, since nothing there reads the calendar.
export const READ_CALENDAR = false;
export const TRUTO_KEYCHAIN = {account: 'jobadabra.gmail.truto-account', email: 'jobadabra.gmail.truto-email'};
// Always on's names for the connection (the person's own GitHub repo's secrets; src/sources/gmail_truto.py credentials reads them there first).
export const TRUTO_REPO_SECRETS = {GMAIL_TRUTO_TENANT: 'jobadabra.gmail.truto-tenant', GMAIL_TRUTO_ACCOUNT: 'jobadabra.gmail.truto-account'};

/** The Truto connection for Always on (plan 6/6): {GMAIL_TRUTO_TENANT, GMAIL_TRUTO_ACCOUNT} when both are kept here, else {}; never logged. */
export function trutoSecrets(readItem) {
  const values = Object.fromEntries(Object.entries(TRUTO_REPO_SECRETS).map(([name, service]) => [name, readItem(service)]));
  return Object.values(values).every(Boolean) ? values : {};
}

/** {connected, email, via: 'truto'} from the secret store alone, no call: connected when the account and its address are kept. */
export function trutoState(readItem) {
  const account = readItem(TRUTO_KEYCHAIN.account), email = readItem(TRUTO_KEYCHAIN.email);
  return account && email ? {connected: true, email, via: 'truto'} : {connected: false, via: 'truto'};
}

/** POST JSON to the website, 15 s at most. */
export async function postJson(url, body) {
  const response = await fetch(url, {method: 'POST', body: JSON.stringify(body), headers: {'Content-Type': 'application/json'}, signal: AbortSignal.timeout(15000)});
  return response.json().catch(() => ({ok: false, error: `the website answered ${response.status}`}));
}
export const WAIT_MS = 10 * 60 * 1000;   // choosing an account and reading Google's screen can take a while; Cancel ends it sooner

/** The engine's one JSON answer line, or null when it printed none (a crash). */
const answerOf = stdout => { try { return JSON.parse(String(stdout || '').trim().split('\n').pop()); } catch { return null; } };

/** Ends a waiting Connect Gmail (the Cancel button): connectGmail then answers {ok: false, code: "cancelled"}; nothing to cancel is a no-op. */
export function cancel() {
  active?.resolve();
  active = undefined;
  cancelFlow(FLOW);
}

/**
 * Connect Gmail: `run(args, input)` runs `python -m <args>` (input on stdin) and resolves {code, stdout}; `openExternal(url)` opens the person's browser;
 * `post(url, body)` resolves the website's JSON answer; `step(name)` hears each step as it begins (lib/flow-health.js FLOWS.gmail).
 * @returns {Promise<{ok: true, email: string} | {ok: false, code: string, said?: string}>} code: site (no link), browser, cancelled, timeout, account, or the engine's own
 */
export async function connectGmail({run, openExternal, post, site = SITE, timeout = WAIT_MS, step = () => {}}) {
  cancel();
  const attempt = Promise.withResolvers();
  active = attempt;
  try {
    return await openConnection({run, openExternal, post, site, timeout, step}, attempt);
  } finally {
    if (active === attempt) active = undefined;
  }
}

async function openConnection({run, openExternal, post, site, timeout, step}, attempt) {
  const cancelled = {ok: false, code: 'cancelled'};
  step('prepare');
  const prepared = await Promise.race([run(['src.sources.gmail_truto', 'tenant']), attempt.promise]);
  if (active !== attempt) return cancelled;
  const tenant = answerOf(prepared?.stdout)?.tenant;
  if (!tenant) return {ok: false, code: 'failed'};
  step('link');
  const {state, result} = begin(FLOW, {timeout, timeoutError: 'timeout'});
  const linked = await Promise.race([
    post(`${site}/api/gmail/link`, {tenant, state}).catch(error => ({ok: false, error: error.message})),
    attempt.promise,
  ]);
  if (active !== attempt) return cancelled;
  if (!linked?.ok || !/^https:\/\//.test(linked.url || '')) {
    fail(FLOW, 'site');
    await result;
    return {ok: false, code: 'site', said: linked?.error || ''};
  }
  step('browser');
  try {
    await Promise.race([openExternal(linked.url), attempt.promise]);
    if (active !== attempt) return cancelled;
    step('consent');
  } catch {
    if (active !== attempt) return cancelled;
    fail(FLOW, 'browser');
  }
  const answer = await result;
  if (active !== attempt) return cancelled;
  if (!answer.ok) return {ok: false, code: {timeout: 'timeout', browser: 'browser'}[answer.error] || 'failed'};
  const account = answer.fields.integrated_account_id;
  if (!account) return {ok: false, code: 'account'};
  step('save');
  const saved = answerOf((await run(['src.sources.gmail_truto', 'save'], JSON.stringify({account}))).stdout);
  return saved || {ok: false, code: 'failed'};
}
