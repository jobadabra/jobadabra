// Guard: safety — what may settle the person's Submit in Chrome (extension/person-press.js): without it a press that sent the application could be read as unsent, and Full automation would send it again.
import assert from 'node:assert/strict';
import { test } from 'node:test';

globalThis.chrome ||= { storage: { session: {}, local: {} }, runtime: {}, tabs: {} };
const { firstPress, goesOn, settleNextStep } = await import('../../extension/person-press.js');
const NEXT = { ok: true, confirmation: false, error: '', botCheck: false };

test('only a page the AI read as no confirmation, with no robot check, that is the application form with fields, shows the application goes on', () => {
  assert.equal(goesOn(NEXT, 3, 'form'), true);
  for (const [why, verdict, inputs, role] of [['a confirmation', { ...NEXT, confirmation: true }, 3, 'form'], ['the AI did not answer', { ...NEXT, error: 'busy' }, 3, 'form'], ['a robot check', { ...NEXT, botCheck: true }, 3, 'form'],
    ['an older app that says nothing of a robot check', { ok: true, confirmation: false }, 3, 'form'], ['no field to fill', NEXT, 0, 'form'], ['a sign-in page', NEXT, 2, 'account'], ['a page with no form', NEXT, 1, 'no-form'], ['no answer at all', null, 3, 'form']])
    assert.equal(goesOn(verdict, inputs, role), false, why);
});

test('a next step on a new address is settled when its page was read, once, with the press it belongs to', async () => {
  const roles = ['', '', 'form'], told = [];
  const parts = { role: async () => roles.shift(), wait: async () => {}, tell: async (...args) => { told.push(args.slice(1)); } };
  assert.equal(await settleNextStep({ id: 1, url: 'u' }, { press: 70 }, NEXT, 3, parts), true);
  assert.deepEqual(told, [[70, 'next-step']]);
});

test('a page never read, one that is no form, and an app that cannot be reached leave the press held', async () => {
  const told = [], tell = async () => { told.push(1); };
  assert.equal(await settleNextStep({ id: 1, url: 'u' }, { press: 70 }, NEXT, 3, { role: async () => '', wait: async () => {}, tell }), false);
  assert.equal(await settleNextStep({ id: 1, url: 'u' }, { press: 70 }, NEXT, 3, { role: async () => 'account', wait: async () => {}, tell }), false);
  assert.deepEqual(told, []);
  assert.equal(await settleNextStep({ id: 1, url: 'u' }, { press: 70 }, NEXT, 3, { role: async () => 'form', wait: async () => {}, tell: async () => { throw new Error('closed'); } }), false);
});

test('the click and the submit event of one press carry one name; a later press, or another tab, has its own', () => {
  assert.deepEqual([firstPress(1, 1000), firstPress(1, 1040), firstPress(2, 1050), firstPress(1, 2500)], [1000, 1000, 1050, 2500]);
});
