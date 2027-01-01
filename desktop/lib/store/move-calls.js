// The site's side of a move of the person's data: POST /api/store/move (contract: ~/Documents/jobadabra/ONE-DATABASE-API.md). Only with this computer's own token, which goes to our site and never along a redirect.
// Guard: test/unit/main/server-move.test.js.
import {SITE} from '../updater.js';
import {signedIn} from './device.js';

const TIMEOUT_MS = 30_000;

/** `act`: 'state' | 'begin' | 'commit' | 'drop'. -> {ok: true, state, store, moveId, …} or {ok: false, status, error, why}; status 0: no answer, so whether it was done there is not known. Never throws. */
export async function moveCall(storage, act, {moveId = '', to = '', counts = null, lost = false} = {}, {fetcher = fetch} = {}) {
  const {token} = signedIn(storage);
  if (!token) return {ok: false, status: 401, error: 'signed out', why: ''};
  try {
    const answer = await fetcher(`${SITE}/api/store/move`, {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), headers: {'content-type': 'application/json', authorization: `Bearer ${token}`},
      body: JSON.stringify({do: act, ...(moveId && {moveId}), ...(to && {to}), ...(counts && {counts}), ...(lost && {lost})})});
    const said = await answer.json().catch(() => null);
    if (answer.ok && said?.ok) return said;
    // A 200 that is not the site's own answer (a proxy's page) says nothing about what was done.
    return {ok: false, status: answer.ok || answer.status >= 500 ? 0 : answer.status, error: said?.error || '', why: said?.why || ''};
  } catch (error) { return {ok: false, status: 0, error: '', why: error?.name === 'TimeoutError' ? '' : 'offline'}; }   // no line at all; a slow answer is not that
}
