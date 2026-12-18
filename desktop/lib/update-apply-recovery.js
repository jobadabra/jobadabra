// One-use evidence that the in-app installer interrupted specific pre-ready background applications.

export const PRE_READY = new Set(['queued', 'preflight', 'filling']);

/** Return the evidence for a prepared update whose only pending work can safely resume, or null. Called only for the updater's own quit request. */
export function prepareUpdateRecovery(storage, sessions) {
  const {lastStartedVersion, updateTried} = storage.settings();
  if (!updateTried?.to || !updateTried.from || updateTried.from !== lastStartedVersion || updateTried.to === updateTried.from || !sessions.length) return null;
  const recoverable = sessions.every(item => item.id && !item.outcome && item.stuck !== 'stopped' && !item.background?.manualOverride &&
    !item.background?.readyAt && PRE_READY.has(item.background?.state));
  return recoverable ? {from: updateTried.from, to: updateTried.to, sessions: sessions.map(item => item.id)} : null;
}

/** Consume proof at startup. A changed version alone never grants resume authority, and failed or replayed evidence yields no sessions. */
export function takeUpdateRecovery(storage, updated) {
  try {
    const {lastStartedVersion, updateRecovery} = storage.settings();
    if (!updateRecovery) return [];
    storage.saveSettings({updateRecovery: null});
    if (storage.settings().updateRecovery || !updated || updateRecovery.to !== lastStartedVersion || updateRecovery.from === lastStartedVersion) return [];
    return Array.isArray(updateRecovery.sessions) ? updateRecovery.sessions : [];
  } catch { return []; }
}
