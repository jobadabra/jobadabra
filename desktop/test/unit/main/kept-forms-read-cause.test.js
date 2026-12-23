// Guard: data — a form that could not be read at quit says at which step and why in the log, so a lost edit can be traced without asking the person.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createFormKeeper} from '../../../lib/kept-forms-keeper.js';

const item = {id: 's1', url: 'https://jobs.example.test/1', background: {state: 'ready_for_review'}};
const failed = () => Object.assign(new TypeError('fetch failed'), {cause: {code: 'UND_ERR_SOCKET'}});

for (const [step, parts] of [['tab', {page: async () => { throw failed(); }}], ['page', {page: async () => 'ws://127.0.0.1:1/x', read: async () => { throw failed(); }}]]) {
  test(`A265: a failed form read at the ${step} step is logged with that step and its cause`, async () => {
    const lines = [];
    await createFormKeeper({kept: {read: () => null}, ...parts, log: (...line) => lines.push(line)}).snap(item);
    assert.deepEqual(lines.filter(line => line[1] === 'filled form not kept').map(line => line[2]), [{session: 's1', error: 'fetch failed', step, cause: 'UND_ERR_SOCKET'}]);
  });
}
