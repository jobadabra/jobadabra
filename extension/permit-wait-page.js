// The page side of permit-wait.js: how a held permit question is read, asked again and filled in a real tab (A157).
import {apiFor, inPage, settings, withFillSettings} from './flow.js';
import {readReply} from './ai-reply.js';
import {fillOne} from './fill-one.js';
import {handInField} from './hand-in-field.js';
import {clearOne, permitWait} from './permit-wait.js';

export const permits = permitWait({
  read: (tab, ids) => inPage(tab.id, list => Object.fromEntries(list.map(id => [id, window.__jobadabraReadBack?.shownFor(id) || ''])), [ids]).catch(() => ({})),
  ask: async (tab, body) => {
    const config = await withFillSettings(await settings(), tab.id);
    return apiFor(tab.id, config, '/extension/answer', {method: 'POST', body: JSON.stringify({url: tab.url, ...body, test: !!config.testMode})}).then(readReply).catch(() => null);
  },
  fill: (tab, label, value) => fillOne({tabId: tab.id, target: {tabId: tab.id}, label, value}),
  clear: (tab, field) => inPage(tab.id, clearOne, [field]).catch(() => false),
  typing: tab => handInField(tab.id),
  store: {get: async key => (await chrome.storage.session.get(key))[key], set: (key, value) => chrome.storage.session.set({[key]: value})},
});
