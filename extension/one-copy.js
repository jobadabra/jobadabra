// Two Jobadabra extensions in one Chrome profile (the app's folder copy, the Chrome Web Store one, its beta): one works on pages, the others rest. Guards: desktop/test/unit/extension/extension-one-copy.test.js
// and, with two real copies, desktop/integration/extension/two-copies.test.mjs.
//
// Why (12 Dec 2026, owner's go on the beta listing): nothing kept two copies apart, so both took the page the app opened and both filled the same form.
// The app names our extensions, the one that should work first (`copies` in its answer to the 30 s report, desktop/lib/server.js EXTENSION_IDS). Each copy asks those before it "are you here?"; one that answers
// means this copy starts nothing new. Chrome carries that message only between extensions of one profile, so a copy in another profile, switched off or removed never makes this one rest.
// The list comes from the app so that copies already installed learn of a new one (the beta item's ID). A copy from before this file cannot answer, and works beside the other as it always did.

const BUILT_IN = ['gpffoneapcfceflfmfgedkcfbommgcfk', 'nmbnjhmpofifgcdalfefddbiihccogoi'];   // until the app has answered once: the folder copy, then the store's (the order of server.js EXTENSION_IDS)
const HERE = 'jobadabra-here';
const FRESH_MS = 5000;    // a page's load events come together: they share one look
const ANSWER_MS = 3000;   // a copy that is not there is refused at once; a worker that must start needs a moment
let last = null;   // the last look: {at, found: Promise<boolean>}
const isId = id => /^[a-p]{32}$/.test(id);

/** Our extensions' IDs in the order they should work. */
async function copies() {
  const {copies: named} = await chrome.storage.local.get('copies').catch(() => ({}));
  return Array.isArray(named) && named.length ? named : BUILT_IN;
}

/** Keeps the app's list (its answer to the report). An app from before the list says nothing: the last one stays. */
export async function keepCopies(named) {
  const ids = Array.isArray(named) ? named.filter(isId).slice(0, 6) : [];
  if (!ids.length || String(ids) === String(await copies())) return;
  await chrome.storage.local.set({copies: ids});
  last = null;   // an answer found with the old order says nothing now
}

/** Is that copy installed, on, and in this profile? */
function here(id) {
  const asked = Promise.resolve().then(() => chrome.runtime.sendMessage(id, {type: HERE})).then(answer => answer?.here === true, () => false);
  let timer;
  return Promise.race([asked, new Promise(done => { timer = setTimeout(done, ANSWER_MS, false); })]).finally(() => clearTimeout(timer));
}

async function look() {
  const own = chrome.runtime.id, all = await copies(), place = all.indexOf(own);
  const ahead = place < 0 ? all : all.slice(0, place);   // a copy the app does not name (yet) goes after the named ones
  return (await Promise.all(ahead.map(here))).includes(true);
}

/** Does another Jobadabra extension work in this Chrome, so that this one starts nothing? Asked before a copy takes a page (background.js, visit.js, early-dim.js, messages-report.js, site-allow.js, refused-read.js). */
export function anotherWorks(now = Date.now()) {
  if (!globalThis.chrome?.runtime?.id || globalThis.__jobadabraBackgroundOwned === true) return Promise.resolve(false);   // the hidden browser holds one copy, the app's own
  if (!last || now - last.at >= FRESH_MS) last = {at: now, found: look().catch(() => false)};
  return last.found;
}

/**
 * Answers the other copies. Registered while the worker starts, so that their question can wake it.
 * Why (12 Dec 2026, Gitar on #4626): any asker gets the answer. Only a listed one did, so a copy the app does not name yet (the beta item) was told nobody was here, and both worked.
 */
export function answerCopies() {
  chrome.runtime.onMessageExternal?.addListener((message, _sender, reply) => { if (message?.type === HERE) reply({here: true}); return false; });
}
