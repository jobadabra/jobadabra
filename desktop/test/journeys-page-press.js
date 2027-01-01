// The person presses the page's own Submit in the live view, then quits before the site answers (loaded by test/unit/main/journeys.test.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createBackgroundApplyStore} from '../lib/background-apply-store.js';
import {createPagePress} from '../lib/page-press.js';

// Why (1 Jan 2027, double-send table O3): the person pressed the page's own Submit in the live view, quit before the site answered, and the form was filled again.
test('scenario: a click on the page\'s Submit in the live view, then a quit: the app asks "did it go?" and fills nothing again', async () => {
  const URL_ = 'https://jobs.example.test/view', sections = new Map(), events = [], NOW = Date.parse('2027-01-01T12:00:00Z');
  const call = async (_s, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return {id: 'job', url: URL_, stage: 'Kit ready'};
    if (method === 'section') return sections.get(args.name) || '';
    if (method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (method === 'list') return events.filter(e => !args.kind || e.kind === args.kind);
    events.push(args); return args;
  };
  const store = createBackgroundApplyStore({}, {call, now: () => NOW, realNow: () => NOW});
  await store.queue(URL_, 's', 'fill', {mode: 'fill', chosenAt: '2027-01-01T11:00:00Z'});
  await store.claim(URL_, 's', 'hidden');
  await store.ready(URL_, 's', 'hidden', {answer: 'ready', step: 'final', submitControl: 'Send application', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p'});
  const note = createPagePress({item: () => ({url: URL_}), log() {}, now: () => NOW,
    background: () => ({submitControl: async () => 'Send application', personPress: (_type, url, press) => store.pressedInChrome(url, press)})});
  await note('s', {send: async () => ({result: {value: true}})}, {t: 'mouse', type: 'mousePressed', button: 'left', x: 1, y: 1});
  const after = await store.interrupted(URL_, 's', {quit: true, kept: true});
  assert.deepEqual([after.state, after.reason], ['needs_user_handoff', 'submission_outcome_unknown']);
});
