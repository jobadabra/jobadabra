// This computer's sign-in to the account's database: a code is mailed to the account's address, and the code gets this computer its own token.
// Contract: ~/Documents/jobadabra/ONE-DATABASE-API.md "Who is asking". The token and the account's id (it stays when the
// address changes) are kept as secrets (the Keychain's way), never in settings or a log. Not reached by any screen yet. Guarded by desktop/test/unit/main/store-device.test.js.
import os from 'node:os';
import {siteHeaders} from '../device-secret.js';
import {SITE} from '../updater.js';
import {installId} from '../pool-share.js';
import {siteOffForUser} from '../recipes.js';
import {installToken} from '../install-token.js';
import {isTwin} from '../twin.js';
import {log as appLog} from '../log.js';

const TOKEN = 'JOBADABRA_DEVICE_TOKEN', ACCOUNT = 'JOBADABRA_DEVICE_ACCOUNT';
export const KIND = {darwin: 'mac', win32: 'windows'}[process.platform] || 'linux';

/** One call to the site. -> {ok: true, …its answer} or {ok: false, status, error, devices?, offered?}: status 0 when it could not be reached. Never throws, never follows a redirect. */
async function ask(fetcher, path, {method = 'POST', body, token, headers} = {}) {
  try {
    const answer = await fetcher(`${SITE}${path}`, {method, redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: {'content-type': 'application/json', ...headers, ...(token && {authorization: `Bearer ${token}`})}, ...(body && {body: JSON.stringify(body)})});
    const said = await answer.json().catch(() => null);
    return answer.ok && said?.ok ? said : {ok: false, status: answer.status, error: said?.error || '', ...(Array.isArray(said?.devices) && {devices: said.devices}), ...(said?.offered === true && {offered: true})};
  } catch { return {ok: false, status: 0, error: ''}; }
}

// The install's proof (this install's token and its own secret), which is how the site tells one computer from another before any sign-in.
async function installKey(storage, fetcher) {
  const install = installId(storage), token = await installToken(storage, install, 'ai', {base: SITE, fetcher});
  return token ? `JPF1.${install}.${token}` : '';
}

/** Whether the site offers signing this computer in: only when it says so (`offered: true`) to this install; anything else, and no answer, is no. */
export async function offered(storage, {fetcher = fetch, key = installKey} = {}) {
  if (siteOffForUser()) return false;
  const proof = await key(storage, fetcher).catch(error => { appLog('account', 'signed in without this computer\'s proof', {error: error.name}); return ''; });
  return !!proof && (await ask(fetcher, '/api/device', {method: 'GET', headers: siteHeaders(storage, proof)})).offered === true;
}

/** Whether the site offers sign-in to a computer it does not know (Welcome, before setup). Asked with no key, so looking at Welcome registers nothing; no answer is no. */
export const offeredToAnyone = async ({fetcher = fetch} = {}) => !siteOffForUser() && (await ask(fetcher, '/api/device', {method: 'GET'})).offered === true;

/** Asks for a code to be mailed to `email`. -> {ok, minutes, ask}; `ask` goes back with the code. */
export const start = (email, {fetcher = fetch, language} = {}) => ask(fetcher, '/api/device/start', {body: {email: email.trim(), ...(language && {language})}});

/** Gives the code. On success this computer is signed in: its token is kept. -> {ok} or {ok: false, status, error} ('expired', 'wrong', 'locked', 'devices'…). */
export async function verify(storage, {email, code, ask: asked}, {fetcher = fetch, name = os.hostname(), key = installKey} = {}) {
  // This computer's proof goes along, so that signing it out later, if it is lost, also stops what runs on our servers under it. No proof, and the sign-in goes on.
  const proof = await key(storage, fetcher).catch(error => { appLog('account', 'signed in without this computer\'s proof', {error: error.name}); return ''; });
  const got = await ask(fetcher, '/api/device/verify', {...(proof && {headers: siteHeaders(storage, proof)}), body: {email: email.trim(), code: String(code).trim(), ask: asked, kind: KIND, name: name.slice(0, 60) || 'Computer'}});
  if (!got.ok) return got;
  if (typeof got.token !== 'string' || !got.token.startsWith('DT1.') || typeof got.account !== 'string' || !got.account) return {ok: false, status: 200, error: ''};
  storage.setSecret(TOKEN, got.token);
  storage.setSecret(ACCOUNT, got.account);
  return {ok: true};
}

/** {token, account (its id)} of this computer's sign-in, '' each when there is none. */
export const signedIn = storage => ({token: storage.secret(TOKEN), account: storage.secret(ACCOUNT)});

/** Whether this computer's data has its home on our servers: after that our site takes the account's store only from a signed-in computer (409 "moved" for the install key). */
export const movedHere = storage => storage.settings?.().store === 'server';

/** One write to the account's store as this signed-in computer, never with the install key instead. -> as ask(); signed out here: {status: 401} and nothing is sent. The twin holds the owner's sign-in: it writes nothing. */
export function asThisComputer(storage, path, {method = 'POST', body, fetcher = fetch} = {}) {
  if (isTwin() || siteOffForUser()) return Promise.resolve({ok: false, status: 0, error: 'twin'});
  const {token} = signedIn(storage);
  return token ? ask(fetcher, path, {method, body, token}) : Promise.resolve({ok: false, status: 401, error: 'signed out'});
}

/** Signs this computer out: the site forgets the device, then the token goes. The account id stays: it names the folder that holds this computer's unsent changes (src/stores/server.py). Without the site's answer the token goes all the same. -> {ok, told}. */
export async function signOut(storage, {fetcher = fetch} = {}) {
  const {token} = signedIn(storage);
  let told = false;
  if (token) told = (await ask(fetcher, '/api/device', {method: 'DELETE', token, body: {id: token.split('.')[1]}})).ok;
  storage.setSecret(TOKEN, '');
  return {ok: true, told};
}

/** The account's signed-in devices. -> {ok, devices: [{id, kind, name, added, seen, this}]} or {ok: false, status, error}. */
export async function list(storage, {fetcher = fetch} = {}) {
  const {token} = signedIn(storage);
  return token ? ask(fetcher, '/api/device', {method: 'GET', token}) : {ok: false, status: 401, error: 'signed out'};
}

/** Signs another device of the account out. -> {ok} or {ok: false, status, error}. */
export async function remove(storage, id, {fetcher = fetch} = {}) {
  const {token} = signedIn(storage);
  return token ? ask(fetcher, '/api/device', {method: 'DELETE', token, body: {id}}) : {ok: false, status: 401, error: 'signed out'};
}
