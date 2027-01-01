// Which copy on our servers this computer is talking to: the site names each store with a random id (`store`); the first one seen after the yes is kept, and another one means the copy was started again from
// another computer: then nothing is sent until the person says yes again (off with the store). Field: agreed with the site's sync route. Guard: test/unit/main/store-push.test.js.
export const CHANGED = 'store changed';

/** What a request to the sync route adds: the id we know, or nothing before the first answer. */
export const asked = storage => (storage.settings().storeId ? {store: storage.settings().storeId} : {});
/** -> false when the answer is from another store than the one we said yes to; the first id seen is kept. */
export function same(storage, answer) {
  if (answer?.error === CHANGED) return false;
  const known = storage.settings().storeId, told = answer?.store;
  if (told && !known) storage.saveSettings({storeId: told});
  return !told || !known || told === known;
}
/** The yes was taken back or given again: the next answer names the store anew. */
export const forget = storage => storage.saveSettings({storeId: ''});
