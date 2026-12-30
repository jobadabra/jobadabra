// Journey scenario (imported by test/unit/main/journeys.test.js): a job's kept page is opened again on the very address its hand-off names, and it still fills.
// Why (CI run 52464282434, 29 Dec 2026): the extension "moved" the tab to the address it already showed; with the fill mark that changes only the fragment, so nothing loaded and no fill began.
// The real app side (keepForJob, the hand-off route, sessionTabUrl) and the real extension side (ready-handoff.js); only the tab is made up, with the browser's one rule that matters here.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createReadyHandoff} from '../../extension/ready-handoff.js';
import {keepForJob} from '../lib/ready-handoff.js';
import {handoffRoute} from '../lib/ready-handlers.js';
import {sessionTabUrl} from '../lib/session-tab.js';
import * as terminals from '../lib/terminals.js';

const POSTING = 'https://jobs.example.com/o/night-page-shown?check=auto';

test('scenario: the kept page of a job held at a check is opened on the address it was kept from: that load fills it, never waits for a second one (29 Dec 2026)', async () => {
  const opened = sessionTabUrl(POSTING, 'f1'), session = {}, loads = [opened], filled = [], served = [];
  terminals._reset();
  terminals.startForm({id: 'f1', url: POSTING, company: 'Example'});
  assert.equal(keepForJob({url: opened, snapshot: {fields: [{id: 'first_name', type: 'text', value: 'Ada'}], files: []}}, POSTING), true);
  let shown = opened;
  const flow = createReadyHandoff({
    chrome: {storage: {session: {set: async items => Object.assign(session, items)}}, permissions: {contains: async () => false}, scripting: {executeScript: async () => [{result: 0}]}, tabs: {reload: async () => { loads.push(shown); }}},
    api: async (path, init) => { const answer = handoffRoute(JSON.parse(init.body)); served.push(answer.handoff?.url || null); return answer; },
    sessionGet: async name => ({[name]: session[name]}),
    // As a browser: an address that differs only in its fragment is not a new load.
    move: async (tabId, url) => { if (url.split('#')[0] !== shown.split('#')[0]) loads.push(url); shown = url; },
  });
  // background.js openMarked, per load: ask while loading; when the load ends, put the night's storage back, then fill.
  for (let i = 0; i < loads.length && i < 3; i++) {
    if (await flow.takeHandoff(1, loads[i], 'loading')) continue;
    if (await flow.takeHandoff(1, loads[i], 'complete')) continue;
    await flow.restoreHandoff(1);
    filled.push(loads[i]);
  }
  assert.deepEqual(served, [opened], 'the app served the kept page, the very address the tab shows');
  assert.deepEqual(filled, [opened]);
});
