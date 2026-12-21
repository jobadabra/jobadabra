// Guard: safety — Continue, Fill it again, Reopen and Start again on a real application press the app's own handlers (sessionFillAgain / sessionRestart / the tab reopen), never a toast.
// Why (21 Dec 2026, owner): recovery resumes the same session; #5068 must not turn those buttons into a message.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const doc = globalThis.document, find = doc.getElementById.bind(doc);
doc.getElementById = id => { const old = find(id); if (old) return old; const node = doc.createElement('div'); node.id = id; doc.body.append(node); return node; };
const calls = [];
const item = {id: 's1', kind: 'form', url: 'https://jobs.example.test/1', title: 'Engineer', company: 'Acme', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'app_closed', manualOverride: true}};
globalThis.window.pilot = new Proxy({state: async () => ({settings: {}}), sessions: async () => [item],
  sessionFillAgain: async id => { calls.push(['fillAgain', id]); return {ok: false}; }, sessionRestart: async id => { calls.push(['restart', id]); return {ok: false}; }},
{get: (all, key) => all[key] || (async () => null)});
const {doStep} = await import('../../../renderer/pages/step-press.js');
const {rowOf} = await import('../../../renderer/pages/needs-list.js');

for (const [step, call] of [['Continue', 'fillAgain'], ['FillAgain', 'fillAgain'], ['StartAgain', 'restart'], ['OpenBrowser', 'restart']]) {
  test(`the real ${step} button calls ${call} on the application`, async () => {
    calls.length = 0;
    const row = rowOf({key: item.id, step: [step, {}], title: item.title, company: item.company, logo: doc.createElement('span'), press: (s, button) => doStep(item, [step, {}], button), open: () => {}}, () => {});
    const button = row.querySelector('button');
    await button.run({currentTarget: button, stopPropagation() {}});
    assert.deepEqual(calls, [[call, 's1']]);
  });
}
