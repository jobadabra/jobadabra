// Guard: data, privacy — a refused change is dropped only after the person says so; a refusal of our own making is reported as a code, never with its content.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanProblem} from '../../../lib/problem-report.js';
import {registerAccountSync} from '../../../lib/account-sync-handlers.js';

const ROWS = [{id: 7, table: 'applications', job: 'Secret Title · Secret Co', fields: ['stage'], why: 'invalid', ours: 'invalid'}, {id: 8, table: 'applications', job: 'x', fields: [], why: 'sent', ours: ''}, {id: 9, table: 'sections', job: 'x', fields: ['markdown'], why: 'invalid', text: 'made up letter', ours: ''}];

function setup(...responses) {
  const handlers = {}, did = [], reports = [], copied = [], asked = [];
  registerAccountSync({DEMO: false, dialog: {showMessageBox: async (_, options) => (asked.push(options.buttons), {response: responses.shift()})}, getWindow: () => null, ipcMain: {handle: (name, fn) => { handlers[name] = fn; }},
    storage: {settings: () => ({store: 'server'})}, every: () => null, carrying: () => {}, report: said => reports.push(said), copy: async text => copied.push(text),
    call: async (_, entity, method, kwargs) => { did.push([method, kwargs?.id]); return method === 'refused' ? ROWS : true; }});
  return {list: () => handlers.accountRefused(), act: (id, what) => handlers.accountRefusedAct(null, id, what), did, reports, copied, asked};
}

test('what changed elsewhere is read in at the start and every minute, only with the account store', async () => {
  const timers = [], did = [];
  const register = store => registerAccountSync({DEMO: false, dialog: {}, getWindow: () => null, ipcMain: {handle: () => {}}, storage: {settings: () => ({store})}, carrying: () => {},
    every: (run, ms) => { timers.push({run, ms}); }, call: async (_, entity, method) => { did.push(method); return []; }});
  register('server');
  assert.deepEqual(did, ['refresh']);
  timers.find(timer => timer.ms === 60_000).run();
  assert.deepEqual(did, ['refresh', 'refresh']);
  register('notion');
  assert.equal(did.length, 2);
});

test('only our own fault is reported, and only as a code', async () => {
  const one = setup(0);
  await one.list();
  assert.equal(one.reports.length, 1);
  const sent = cleanProblem(one.reports[0]);
  assert.deepEqual(sent, {signal: 'state', check: 'account-refused', code: 'invalid'});
});

test('Drop asks first; Try again does not', async () => {
  const no = setup(0);
  assert.deepEqual(await no.act(7, 'drop'), {ok: false, cancelled: true});
  assert.ok(!no.did.some(([method]) => method === 'drop'));
  const yes = setup(1);
  assert.deepEqual([await yes.act(7, 'drop'), await yes.act(8, 'retry')], [{ok: true}, {ok: true}]);
  assert.deepEqual(yes.did.filter(([method]) => !['refused', 'refresh'].includes(method)), [['drop', 7], ['retry', 8]]);   // refresh: the read at the start
});

test('a text can be copied before it is dropped, and copying drops nothing by itself', async () => {
  const one = setup(1, 0);
  assert.deepEqual(await one.act(9, 'drop'), {ok: false, cancelled: true});
  assert.deepEqual([one.copied, one.asked[0].length, one.asked.length], [['made up letter'], 3, 2]);
  assert.ok(!one.did.some(([method]) => method === 'drop'));
});

test('OK takes the account\'s row without asking, only for a job already marked sent', async () => {
  const one = setup();
  assert.deepEqual([await one.act(8, 'ok'), await one.act(7, 'ok')], [{ok: true}, {ok: false, cancelled: true}]);
  assert.deepEqual([one.asked.length, one.did.filter(([method]) => method === 'drop')], [0, [['drop', 8]]]);
});
