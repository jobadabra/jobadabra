// Is the person's Chrome extension older than this app's, and what can be done about it: one answer for the Settings card and the Jobs bar (renderer/pages/extension-update.js).
// Guard: desktop/test/unit/extension/extension-update.test.js.
//
// Why (12 Dec 2026, owner: "I think I'm not having the latest chrome extension... Can we add a popup to update the chrome Jobadabra extension every time there is a new version?"): a beta app,
// or a stable one while Google still reviews, is ahead of the store. "Update it" is only true when the store has a newer version, so the app asks the store itself; that also answers for an
// extension too old to ask (extension/store-update.js).
import * as server from './server.js';
import {STORE_EXTENSION_ID} from './server-env.js';
import {olderThan} from './extension-target.js';
import {guarded} from './real-world.js';

// The address Chrome itself asks for updates (public, no login): the question holds the extension's public id and nothing about the person. prodversion: any Chrome the extension runs on.
export const STORE_CHECK = `https://clients2.google.com/service/update2/crx?response=updatecheck&acceptformat=crx3&prodversion=150.0&x=id%3D${STORE_EXTENSION_ID}%26uc`;
const KEEP_MS = 60 * 60 * 1000, RETRY_MS = 10 * 60 * 1000;
export const GRACE_MS = 3 * 60 * 1000;   // the extension updates itself within a minute or two (extension/store-update.js): nothing is said before that. Counted from each start of the app, so it stays short

/** The published version in the store's answer, '' when it names none. */
export const storeVersionIn = xml => /<updatecheck\b[^>]*\sversion="([\d.]+)"/.exec(String(xml))?.[1] || '';

/** Reads the published version, kept for an hour. A failed read keeps the last known one ('' before the first) and is tried again after 10 minutes. -> async now => version */
export function storeReader(fetcher = guarded(globalThis.fetch, 'ask the Chrome Web Store for its version')) {
  let kept = {until: 0, version: ''};
  return async (now = Date.now()) => {
    if (now < kept.until) return kept.version;
    let version = '';
    try { const answer = await fetcher(STORE_CHECK, {signal: AbortSignal.timeout(10000)}); if (answer.ok) version = storeVersionIn(await answer.text()); } catch { /* offline: asked again later */ }
    kept = {until: now + (version ? KEEP_MS : RETRY_MS), version: version || kept.version};
    return kept.version;
  };
}

/**
 * seen: the person's check-in {id, version} or null; latest: the version this app ships; store: the published one ('' = not known).
 * -> {state, version, target, standing}: '' nothing to say · 'update' the store has a newer one (target) · 'on-way' the store has none yet · 'reload' a copy loaded from a folder, whose files are newer (target).
 * standing: what the settings row says beside the version: the state, 'current' for a copy that is not older, '' when nothing is known.
 */
export function updateOf({seen, latest, store}) {
  const version = seen?.version || '', is = (state, target = '') => ({state, version, target, standing: state});
  if (!version || !latest) return is('');
  if (!olderThan(version, latest)) return {...is(''), standing: 'current'};
  if (seen.id !== STORE_EXTENSION_ID) return is('reload', latest);
  if (!store) return is('');
  return olderThan(version, store) ? is('update', store) : is('on-way');
}

/** The window's question, answered from the last check-in. newest: the store's version, '' when it did not answer; the card names it in every state (owner, 13 Dec 2026), so the store is asked whatever copy runs.
 * channel(): the app's update channel (lib/update-channel.js channelOf). On beta or test, 'on-way' is 'next-stable' with `ahead` (the version this app ships): the store gets it only with the next stable
 * release. Why (owner, 18 Dec 2026, via coordinator 27, "All three"): a beta app's card said "on its way" for days, though betas never go to the store. */
export function createExtensionUpdate({tell = server.noteStoreNewest, seen = server.extensionSeen, latest = server.latestExtension, readStore = storeReader(), now = Date.now, channel = () => 'stable'} = {}) {
  let first = {key: '', at: 0};
  return async () => {
    const copy = seen(), ships = latest(), newest = await readStore(now());
    tell(newest);   // an old store copy is asked to load it (lib/old-store-reload.js)
    const known = updateOf({seen: copy, latest: ships, store: newest});
    const found = {...(known.state === 'on-way' && channel() !== 'stable' ? {...known, state: 'next-stable', standing: 'next-stable', ahead: ships} : known), newest};
    const key = found.target && `${found.version} ${found.target}`;
    if (key !== first.key) first = {key, at: now()};
    return key && now() - first.at < GRACE_MS ? {...found, state: ''} : found;
  };
}
