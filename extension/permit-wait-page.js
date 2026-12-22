// The page side of permit-wait.js: how a held permit question is read, asked again and filled in a real tab (A157).
import {apiFor, clickCombos, inPage, permitHooks, settings, withFillSettings} from './flow.js';
import {readReply} from './ai-reply.js';
import {fillOne} from './fill-one.js';
import {handInField} from './hand-in-field.js';
import {clearOne, markStale, permitWait} from './permit-wait.js';

export const permits = permitWait({
  read: (tab, ids) => inPage(tab.id, list => Object.fromEntries(list.map(id => [id, window.__jobadabraReadBack?.shownFor(id) || ''])), [ids]).catch(() => ({})),
  ask: async (tab, body) => {
    const config = await withFillSettings(await settings(), tab.id);
    return apiFor(tab.id, config, '/extension/answer', {method: 'POST', body: JSON.stringify({url: tab.url, ...body, test: !!config.testMode})}).then(readReply).catch(() => null);
  },
  fill: (tab, label, value) => fillOne({tabId: tab.id, target: {tabId: tab.id}, label, value}),
  clear: (tab, field) => inPage(tab.id, clearOne, [field]).catch(() => false),
  hold: (tab, field, on) => inPage(tab.id, markStale, [field, on]).catch(() => {}),
  replace: async (tab, field, value) => {
    if ((await withFillSettings(await settings(), tab.id)).clickDropdowns === false) return false;
    if (!await inPage(tab.id, (f, v) => !!window.__jobadabraFillKit?.armCombo(f, v), [field, value]).catch(() => false)) return false;
    await clickCombos(tab.id).catch(() => []);
    return await inPage(tab.id, f => window.__jobadabraReadBack?.shownFor(f) || '', [field]).catch(() => '') === value;
  },
  typing: tab => handInField(tab.id),
  store: {get: async key => (await chrome.storage.session.get(key))[key], set: (key, value) => chrome.storage.session.set({[key]: value})},
});
globalThis.chrome?.tabs?.onRemoved?.addListener(tabId => chrome.storage.session.remove(`permitWait:${tabId}`));
Object.assign(permitHooks, {note: permits.note, again: permits.again});
