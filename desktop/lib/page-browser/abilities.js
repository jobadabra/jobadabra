// The browser functions our extension uses and the app's own engine lacks, answered by the app over the engine's private channel (worker-preload.cjs). Copied into the extension by extension.js; runs in its worker only.
// Invariants: a page never sees this channel; a function the page browser does not offer refuses, it never pretends to have worked.
/* global chrome */
const {ask, listen} = globalThis.jobadabraPage;
const events = {};
const event = name => { const all = new Set(); if (name) events[name] = all; return {addListener: fn => { all.add(fn); }, removeListener: fn => { all.delete(fn); }, hasListener: fn => all.has(fn)}; };
const put = (target, name, value) => Object.defineProperty(target, name, {value, configurable: true, writable: true});
const no = name => async () => { throw new Error(`${name} is not offered in the page browser`); };
const nothing = async () => {};

const NAVIGATION = ['onBeforeNavigate', 'onCommitted', 'onDOMContentLoaded', 'onCompleted', 'onErrorOccurred', 'onCreatedNavigationTarget', 'onReferenceFragmentUpdated', 'onHistoryStateUpdated'];
put(chrome, 'webNavigation', {...Object.fromEntries(NAVIGATION.map(name => [name, event(`webNavigation.${name}`)])), getAllFrames: ({tabId}) => ask('frames', {tabId})});

// The page is off-screen and alone: one window, never in front.
const WINDOW = Object.freeze({id: 1, focused: false, incognito: false, type: 'normal', state: 'normal'});
const same = async () => WINDOW;
put(chrome, 'windows', {WINDOW_ID_NONE: -1, WINDOW_ID_CURRENT: -2, get: same, getCurrent: same, getLastFocused: same, getAll: async () => [WINDOW], update: same, create: no('windows.create'), remove: no('windows.remove'),
  onCreated: event(), onRemoved: event(), onFocusChanged: event()});

// The tab is the only one, so it is the active one; the engine itself says neither, and never says that a tab changed (measured on Electron 44: a fill never began).
const engine = {get: chrome.tabs.get.bind(chrome.tabs), query: chrome.tabs.query.bind(chrome.tabs)};
const alone = tab => tab && {...tab, active: true, highlighted: true, windowId: WINDOW.id};
const get = async id => alone(await engine.get(id));
put(chrome.tabs, 'get', get);
put(chrome.tabs, 'query', async (wanted = {}) => { const {active, highlighted: _h, currentWindow: _c, lastFocusedWindow: _l, windowId: _w, ...rest} = wanted; return active === false ? [] : (await engine.query(rest)).map(alone); });
put(chrome.tabs, 'getCurrent', async () => undefined);
put(chrome.tabs, 'captureVisibleTab', () => ask('picture'));
for (const name of ['create', 'remove', 'goBack']) put(chrome.tabs, name, no(`tabs.${name}`));
for (const name of ['onUpdated', 'onCreated', 'onRemoved']) put(chrome.tabs, name, event(`tabs.${name}`));

put(chrome, 'action', {setBadgeText: nothing, setBadgeBackgroundColor: nothing, setBadgeTextColor: nothing, setTitle: nothing, setIcon: nothing, setPopup: nothing, openPopup: no('action.openPopup'), onClicked: event()});
put(chrome, 'permissions', {contains: async () => true, request: async () => true, remove: async () => false, getAll: async () => ({origins: ['https://*/*'], permissions: []}), onAdded: event(), onRemoved: event()});
// "debugger" is only the name the extension knows: no debugging session exists here. Its real presses and typing go to the engine's input call, which the app may refuse (input.js).
put(chrome, 'debugger', {attach: nothing, detach: nothing, getTargets: async () => [], sendCommand: (_target, method, params) => ask('input', {method, params}), onEvent: event(), onDetach: event()});
put(chrome.runtime, 'openOptionsPage', nothing);

/** Called once the extension's own worker has added its listeners: keeps the app's settings, then says every signal of the page from here on. */
globalThis.__jobadabraPageSignals = async () => {
  await chrome.storage.local.set(await ask('settings'));
  listen(async (name, detail) => {
    const args = name === 'tabs.onUpdated' ? [detail.tabId, detail.info, await get(detail.tabId).catch(() => ({id: detail.tabId, url: detail.url}))] : [detail];
    for (const fn of events[name] || []) { try { fn(...args); } catch (error) { ask('failed', {name, error: String(error?.message || error).slice(0, 200)}); } }
  });
  await ask('ready');
};
