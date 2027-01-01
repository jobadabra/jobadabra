// Where the person's data is kept, in the words the window says (lib/store: Notion, or Jobadabra on this Mac). A page says
// "Saved to Notion 🎤 Interviews" only while Notion holds the data; with the data on this Mac the same sentence names Jobadabra.
// Before the state is read it is Notion, as before 9 Oct 2026. Guarded by test/unit/renderer/store-words.test.js (a ratchet on hard-coded "Notion").
import {shared} from './pages/shared.js';
import {setWhere} from './store-name.js';

export const inNotion = () => (shared.state?.store?.caps || ['links']).includes('links');
// Whether the data lives in the account on our servers (moved): a sentence about what is removed then names our servers too.
export const inAccount = () => !!shared.state?.store?.account;
// "Notion" or "Jobadabra": where it is saved, read from or linked.
export const storeName = () => (inNotion() ? 'Notion' : 'Jobadabra');
// One of two sentences: the Notion one, or the one for data on this Mac.
export const byStore = (notion, mac) => (inNotion() ? notion : mac);

// The window-free modules (store-name.js) follow the same store.
export const syncStoreName = () => setWhere(storeName());
syncStoreName();
