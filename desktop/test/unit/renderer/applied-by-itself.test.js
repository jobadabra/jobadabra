// A job the app marked Applied by itself (a run on our servers, Full automation, the extension's receipt) leaves "Can be applied automatically": the window reads its list again when main says so.
// Why (14 Dec 2026, live test): three sent jobs stood in Applying -> Ready to send with an Apply button until the next start, so a person could apply twice.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();   // the imported pages own background clocks
install();
const doc = globalThis.document, found = doc.getElementById.bind(doc);
doc.getElementById = id => {
  let node = found(id);
  if (!node) { node = doc.createElement('div'); node.id = id; doc.body.append(node); }
  return node;
};
doc.getElementById('search-status').append(doc.createElement('b'), doc.createElement('small'));
for (const kind of ['fresh', 'applied', 'interviews', 'total']) { const card = doc.createElement('button'); card.dataset.stat = kind; doc.body.append(card); }
globalThis.window.dispatchEvent = () => true;
doc.hasFocus ??= () => false;
globalThis.matchMedia ??= () => ({matches: false});
globalThis.Event ??= class { constructor(type) { this.type = type; } };

const url = 'https://jobs.example.test/1', read = {questions: [], match: {missing: [], unjudged: 0}, eligible: true, captcha: false, login: false, accountCreation: false, simple: true};
const row = {url, title: 'Nurse', company: 'Demo Klinik', fit: 90, status: 'saved', stage: 'Kit ready', check: read, skills: []};
let moved = () => {}, stored = row;
globalThis.window.pilot = new Proxy({}, {get: (_, name) => (name === 'onMoved' ? callback => { moved = callback; } : name === 'jobs' ? async () => ({jobs: [{...stored}]}) : async () => null)});
const {shared} = await import('../../../renderer/pages/shared.js');
shared.state = {settings: {}, secrets: {}};
const {hearMoves, showJobsData} = await import('../../../renderer/pages/jobs.js');
const {readyGroups} = await import('../../../renderer/ready-groups.js');
const offered = () => readyGroups(shared.allJobs, [], () => read).auto.length;

test('a job sent without the person is no longer offered with Apply', async () => {
  hearMoves();
  showJobsData({jobs: [{...row}], total: 1});
  assert.equal(offered(), 1);
  stored = {...row, status: 'applied', stage: 'Applied'};
  moved(['applied']);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(shared.allJobs[0].stage, 'Applied');
  assert.equal(offered(), 0);
});
