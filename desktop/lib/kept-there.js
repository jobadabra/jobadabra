// Whether this account's data is kept on our servers and not here: then nothing on this computer may delete it, now or from a delete still owed (our site refuses too).
// Invariant: a refusal drops what was owed from before, so it can never run once the data is back; no request is made. Guard: test/unit/main/kept-there.test.js.

/**
 * '' (delete as always) | 'moved' (it is kept on our servers) | 'moving' (switched there, and the account has not confirmed).
 * Only `store` says where the data is (server-move.js switches it just before the commit). A move stopped while copying stays 'copying' for good, with everything still here (Automation alerts,
 * 2 Jan 2027); on the way back, `store` leaves 'server' only once everything is here.
 */
export function keptThere(storage) {
  const {store, serverMove} = storage.settings?.() || {};
  if (store !== 'server') return '';
  return serverMove?.to === 'server' && serverMove.state !== 'done' ? 'moving' : 'moved';
}

/** For every path that would delete on our servers. -> null (go on) or the answer to give instead; `stored`: nothing there was deleted. */
export function refuseDelete(storage) {
  const state = keptThere(storage);
  if (!state) return null;
  const {hostedSearch, storeConsent} = storage.settings();
  if (hostedSearch?.deleteOwed) storage.saveSettings({hostedSearch: {...hostedSearch, deleteOwed: false, deleteAskedAt: 0}});
  if (storeConsent?.owed) storage.saveSettings({storeConsent: {...storeConsent, owed: 0}});
  return {ok: false, stored: true, keptThere: state};
}
